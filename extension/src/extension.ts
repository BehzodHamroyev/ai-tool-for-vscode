import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as vscode from 'vscode';
import { BehzodAgentClient } from '../../src/agent/client.js';
import { EDIT_TOOLS, type RuleKind } from '../../src/agent/rules.js';
import type {
  ChatMessage,
  NormalizedAgentEvent,
  PendingPermissionRequest,
  PermissionDecision,
} from '../../src/app/types.js';
import { DEFAULT_MODELS, EFFORT_LEVELS, type AvailableModel, type EffortLevel } from '../../src/app/types.js';
import { isSensitiveOrIgnoredPath } from '../../src/utils/paths.js';
import { CheckpointStore, readSnapshot } from './checkpoints.js';
import { DiffViewer, ORIGINAL_SCHEME, PROPOSED_SCHEME } from './diffView.js';
import { PolicyStore } from './policyStore.js';
import type {
  EffortChoice,
  HostCommand,
  ModelState,
  HostMessage,
  ImageAttachment,
  ModelOption,
  PermissionModeId,
  PermissionProfile,
  RuleScope,
  StoredSession,
  WebviewMessage,
} from './protocol.js';
import { SessionStore } from './sessionStore.js';
import { Updater } from './updater.js';
import { Scheduler } from './scheduler.js';
import type { ScheduledTask } from './scheduleUtils.js';

const SECRET_KEY = 'hbAi.apiKey';
const LEGACY_STATE_MESSAGES = 'hbAi.messages';
const LEGACY_STATE_SDK_SESSION = 'hbAi.sdkSessionId';
const STATE_ACTIVE_SESSION = 'hbAi.activeSessionId';
const STATE_ONBOARDED = 'hbAi.onboarded';
const STATE_MODELS = 'hbAi.modelsCache';
const MODES: PermissionModeId[] = ['default', 'acceptEdits', 'plan', 'allowAll'];
const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const MAX_IMAGES = 5;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_CONTEXT_CHARS = 20_000;

function workspaceCwd(): string {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? os.homedir();
}

function makeTitle(text: string): string {
  const one = text.replace(/\s+/g, ' ').trim();
  if (!one) return 'Yangi suhbat';
  return one.length > 60 ? `${one.slice(0, 57)}…` : one;
}

function cfg(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration('hbAi');
}

/** Faol editor haqida: yorliq (composer chip uchun) va promptga qo'shiladigan kontekst. */
function editorContext(): { label: string; prompt: string } | null {
  const ed = vscode.window.activeTextEditor;
  if (!ed || ed.document.uri.scheme !== 'file') return null;
  if (!vscode.workspace.getWorkspaceFolder(ed.document.uri)) return null; // faqat loyiha ichidagi fayllar
  const rel = vscode.workspace.asRelativePath(ed.document.uri, false);
  const sel = ed.selection;
  const hasSel = !sel.isEmpty;
  const a = sel.start.line + 1;
  const b = sel.end.character === 0 && sel.end.line > sel.start.line ? sel.end.line : sel.end.line + 1;
  const label = hasSel ? `${path.basename(rel)}:${a}${b !== a ? `-${b}` : ''}` : path.basename(rel);
  const sensitive = isSensitiveOrIgnoredPath(ed.document.uri.fsPath);
  let prompt = `<ide_context>\nFoydalanuvchi VS Code'da ochiq fayl: ${rel}`;
  if (hasSel) {
    prompt += ` (belgilangan qatorlar ${a}-${b})`;
    if (!sensitive) {
      let text = ed.document.getText(sel);
      if (text.length > MAX_CONTEXT_CHARS) text = `${text.slice(0, MAX_CONTEXT_CHARS)}\n… (qisqartirildi)`;
      prompt += `:\n\`\`\`${ed.document.languageId}\n${text}\n\`\`\``;
    }
  }
  prompt += '\n</ide_context>\n\n';
  return { label, prompt };
}

class ChatProvider implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private readonly client: BehzodAgentClient;
  private readonly store: SessionStore;
  private readonly checkpoints: CheckpointStore;
  readonly policy: PolicyStore;
  private busy = false;
  /** Joriy suhbat; birinchi xabar yuborilganda diskka saqlanadi. */
  private session: StoredSession;
  private readonly pending = new Map<string, (d: PermissionDecision) => void>();
  /** Kutilayotgan so'rovlarning tool nomi va kirishi — yangi qoida qo'shilganda qayta baholash uchun. */
  private readonly pendingReqs = new Map<string, { toolName: string; input: Record<string, unknown> }>();
  private ctxTimer: NodeJS.Timeout | undefined;
  /** Hozir bajarilayotgan rejalashtirilgan vazifa nomi (xabarnomalar uchun). */
  private scheduledRun: string | null = null;
  scheduler?: Scheduler;

  constructor(
    private readonly ctx: vscode.ExtensionContext,
    readonly diffs: DiffViewer,
    readonly updater: Updater,
  ) {
    this.policy = new PolicyStore(ctx);
    this.client = new BehzodAgentClient(workspaceCwd(), undefined, this.policy);
    this.store = new SessionStore(path.join(ctx.globalStorageUri.fsPath, 'sessions'));
    this.checkpoints = new CheckpointStore(path.join(ctx.globalStorageUri.fsPath, 'checkpoints'));
    this.migrateLegacy();
    this.session = this.loadInitialSession();
    ctx.subscriptions.push(
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (['hbAi.model', 'hbAi.effort', 'hbAi.fastMode', 'hbAi.showThinking'].some((k) => e.affectsConfiguration(k))) {
          this.postModelState();
        }
        if (e.affectsConfiguration('hbAi.permissionMode')) {
          this.post({ type: 'mode_changed', mode: this.mode() });
          this.postPermissions();
          if (this.mode() === 'allowAll') this.resolveCoveredPending();
        }
        if (e.affectsConfiguration('hbAi.additionalDirectories')) this.postPermissions();
        if (e.affectsConfiguration('hbAi.permissions') || e.affectsConfiguration('hbAi.autoApprove')) this.postPermissions();
      }),
      vscode.window.onDidChangeActiveTextEditor(() => this.scheduleEditorContext()),
      vscode.window.onDidChangeTextEditorSelection(() => this.scheduleEditorContext()),
      ctx.secrets.onDidChange(async (e) => {
        if (e.key === SECRET_KEY) this.post({ type: 'key_status', hasKey: Boolean(await this.getApiKey()) });
      }),
    );
  }

  // ---------- sessiya ----------
  private blankSession(): StoredSession {
    const now = Date.now();
    return {
      id: crypto.randomUUID(),
      title: 'Yangi suhbat',
      cwd: workspaceCwd(),
      model: this.model(),
      sdkSessionId: null,
      createdAt: now,
      updatedAt: now,
      messageCount: 0,
      messages: [],
    };
  }

  /** Eski workspaceState dagi bitta suhbatni yangi tarixga bir martalik ko'chiradi. */
  private migrateLegacy(): void {
    const old = this.ctx.workspaceState.get<ChatMessage[]>(LEGACY_STATE_MESSAGES, []);
    if (old.length === 0) return;
    const first = old.find((m) => m.role === 'user');
    const s = this.blankSession();
    s.title = makeTitle(first?.content ?? 'Eski suhbat');
    s.messages = old;
    s.sdkSessionId = this.ctx.workspaceState.get<string | null>(LEGACY_STATE_SDK_SESSION, null);
    s.createdAt = old[0]?.createdAt ?? s.createdAt;
    s.updatedAt = old[old.length - 1]?.createdAt ?? s.updatedAt;
    this.store.save(s);
    void this.ctx.workspaceState.update(LEGACY_STATE_MESSAGES, undefined);
    void this.ctx.workspaceState.update(LEGACY_STATE_SDK_SESSION, undefined);
    void this.ctx.workspaceState.update(STATE_ACTIVE_SESSION, s.id);
  }

  private loadInitialSession(): StoredSession {
    const activeId = this.ctx.workspaceState.get<string | null>(STATE_ACTIVE_SESSION, null);
    const found = activeId ? this.store.get(activeId) : null;
    return found ?? this.blankSession();
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    const mediaRoot = vscode.Uri.joinPath(this.ctx.extensionUri, 'media');
    view.webview.options = { enableScripts: true, localResourceRoots: [mediaRoot] };
    view.webview.html = this.html(view.webview, mediaRoot);
    view.webview.onDidReceiveMessage((m: WebviewMessage) => void this.onMessage(m));
  }

  private post(msg: HostMessage): void {
    void this.view?.webview.postMessage(msg);
  }

  private persist(): void {
    if (this.session.messages.length === 0) return;
    this.session.updatedAt = Date.now();
    this.session.cwd = workspaceCwd();
    this.store.save(this.session);
    void this.ctx.workspaceState.update(STATE_ACTIVE_SESSION, this.session.id);
  }

  private model(): string {
    return cfg().get<string>('model', 'sonnet');
  }

  /** SDK ro'yxati (supportedModels) → saqlangan nusxa → zaxira ro'yxat. */
  private availableModels(): AvailableModel[] {
    return this.client.sessionController.getCachedModels() ?? this.ctx.globalState.get<AvailableModel[]>(STATE_MODELS) ?? DEFAULT_MODELS;
  }

  private models(): ModelOption[] {
    const list: ModelOption[] = this.availableModels().map((m) => ({
      id: m.id,
      label: m.label,
      description: m.description,
      resolvedModel: m.resolvedModel,
      efforts: m.efforts,
      fastMode: m.fastMode,
    }));
    const cur = this.model();
    if (!list.some((m) => m.id === cur || m.resolvedModel === cur)) {
      list.push({ id: cur, label: cur, description: 'Maxsus model ID', efforts: [...EFFORT_LEVELS] });
    }
    return list;
  }

  private currentModelInfo(): ModelOption | undefined {
    const cur = this.model();
    return this.models().find((m) => m.id === cur) ?? this.models().find((m) => m.resolvedModel === cur);
  }

  private effortChoice(): EffortChoice {
    const v = cfg().get<string>('effort', 'auto');
    return v === 'auto' || (EFFORT_LEVELS as string[]).includes(v) ? (v as EffortChoice) : 'auto';
  }

  /** SDK'ga yuboriladigan effort: model qo'llab-quvvatlamasa — yuborilmaydi (model sukut qiymati). */
  private effectiveEffort(): EffortLevel | undefined {
    const e = this.effortChoice();
    if (e === 'auto') return undefined;
    const efforts = this.currentModelInfo()?.efforts;
    if (efforts && !efforts.includes(e)) return undefined;
    return e;
  }

  private modelState(): ModelState {
    return {
      model: this.model(),
      models: this.models(),
      effort: this.effortChoice(),
      fastMode: cfg().get<boolean>('fastMode', false),
      showThinking: cfg().get<boolean>('showThinking', true),
    };
  }

  private postModelState(): void {
    this.post({ type: 'model_changed', model: this.model(), models: this.models(), modelState: this.modelState() });
  }

  /** Turn tugagach SDK'dan olingan model ro'yxatini saqlaydi (keyingi ishga tushishlar uchun). */
  private syncModelsFromSdk(): void {
    const fresh = this.client.sessionController.getCachedModels();
    if (!fresh?.length) return;
    const old = this.ctx.globalState.get<AvailableModel[]>(STATE_MODELS);
    if (JSON.stringify(old) === JSON.stringify(fresh)) return;
    void this.ctx.globalState.update(STATE_MODELS, fresh);
    this.postModelState();
  }

  private mode(): PermissionModeId {
    const m = cfg().get<string>('permissionMode', 'default');
    return (MODES as string[]).includes(m) ? (m as PermissionModeId) : 'default';
  }

  private includeContext(): boolean {
    return cfg().get<boolean>('includeEditorContext', true);
  }

  /** Kalit faqat foydalanuvchining o'z SecretStorage'idan olinadi (build'ga hech qachon joylanmaydi). */
  private async getApiKey(): Promise<string | undefined> {
    return (await this.ctx.secrets.get(SECRET_KEY)) || undefined;
  }

  private async postInit(): Promise<void> {
    this.post({
      type: 'init',
      messages: this.session.messages,
      title: this.session.title,
      model: this.model(),
      models: this.models(),
      modelState: this.modelState(),
      mode: this.mode(),
      cwd: workspaceCwd(),
      hasKey: Boolean(await this.getApiKey()),
      busy: this.busy,
      onboarded: this.ctx.globalState.get<boolean>(STATE_ONBOARDED, false),
      includeContext: this.includeContext(),
      version: this.updater.currentVersion,
    });
    this.sendEditorContext();
  }

  private sendSessions(open = false): void {
    this.post({
      type: 'sessions',
      sessions: this.store.list(),
      activeId: this.session.messages.length ? this.session.id : null,
      open,
    });
  }

  async setApiKey(): Promise<boolean> {
    const key = await vscode.window.showInputBox({
      title: 'HB AI — Anthropic API kalit',
      prompt: 'Kalit VS Code SecretStorage’da xavfsiz saqlanadi (faylga yozilmaydi).',
      password: true,
      ignoreFocusOut: true,
      validateInput: (v) => (v.trim().startsWith('sk-ant-') ? undefined : 'Kalit "sk-ant-" bilan boshlanishi kerak'),
    });
    if (!key) return false;
    await this.ctx.secrets.store(SECRET_KEY, key.trim());
    return true;
  }

  async clearApiKey(): Promise<void> {
    await this.ctx.secrets.delete(SECRET_KEY);
    void vscode.window.showInformationMessage('HB AI: API kalit o‘chirildi.');
    await this.postInit();
  }

  private startFresh(): void {
    this.session = this.blankSession();
    this.client.permissions.resetSessionAllowances();
    void this.ctx.workspaceState.update(STATE_ACTIVE_SESSION, undefined);
    this.post({ type: 'reset' });
    this.postPermissions();
  }

  async newChat(): Promise<void> {
    if (this.busy) await this.stop();
    this.persist(); // joriy suhbat o'chmaydi, tarixda qoladi
    this.startFresh();
  }

  async openSession(id: string): Promise<void> {
    if (id === this.session.id) return;
    if (this.busy) await this.stop();
    const found = this.store.get(id);
    if (!found) return;
    this.persist();
    this.session = found;
    this.client.permissions.resetSessionAllowances();
    void this.ctx.workspaceState.update(STATE_ACTIVE_SESSION, id);
    this.post({ type: 'session_loaded', title: found.title, messages: found.messages });
    this.postPermissions();
  }

  async showHistory(): Promise<void> {
    await this.focus();
    this.sendSessions(true);
  }

  async focus(): Promise<void> {
    await vscode.commands.executeCommand('hbAi.chatView.focus');
  }

  async stop(): Promise<void> {
    for (const [id, resolve] of this.pending) {
      resolve({ behavior: 'deny', message: 'To‘xtatildi.' });
      void this.diffs.close(id);
    }
    this.pending.clear();
    this.pendingReqs.clear();
    await this.client.interrupt();
  }

  // ---------- editor konteksti ----------
  private scheduleEditorContext(): void {
    clearTimeout(this.ctxTimer);
    this.ctxTimer = setTimeout(() => this.sendEditorContext(), 150);
  }

  private sendEditorContext(): void {
    this.post({ type: 'editor_context', label: editorContext()?.label ?? null });
  }

  /** Belgilangan kodni `@fayl#L1-5` ko'rinishida composer'ga qo'shadi (Ctrl/Cmd+Alt+K). */
  async insertSelection(): Promise<void> {
    const ed = vscode.window.activeTextEditor;
    if (!ed || ed.document.uri.scheme !== 'file') return;
    const rel = vscode.workspace.asRelativePath(ed.document.uri, false);
    const s = ed.selection;
    const ref = s.isEmpty ? `@${rel}` : `@${rel}#L${s.start.line + 1}${s.end.line > s.start.line ? `-${s.end.line + 1}` : ''}`;
    await this.focus();
    this.post({ type: 'insert_text', text: `${ref} ` });
  }

  // ---------- biriktirmalar ----------
  private readImage(fsPath: string): ImageAttachment | string {
    const type = IMAGE_TYPES[path.extname(fsPath).toLowerCase()];
    if (!type) return 'not-image';
    try {
      const st = fs.statSync(fsPath);
      if (st.size > MAX_IMAGE_BYTES) return `${path.basename(fsPath)}: rasm 5 MB dan katta`;
      return { name: path.basename(fsPath), mediaType: type, data: fs.readFileSync(fsPath).toString('base64') };
    } catch {
      return `${path.basename(fsPath)}: o‘qib bo‘lmadi`;
    }
  }

  private handleFiles(uris: vscode.Uri[]): void {
    const images: ImageAttachment[] = [];
    const mentions: string[] = [];
    const errors: string[] = [];
    for (const u of uris) {
      if (u.scheme !== 'file') continue;
      const img = this.readImage(u.fsPath);
      if (typeof img !== 'string') {
        images.push(img);
      } else if (img === 'not-image') {
        if (vscode.workspace.getWorkspaceFolder(u)) mentions.push(`@${vscode.workspace.asRelativePath(u, false)}`);
        else errors.push(`${path.basename(u.fsPath)}: loyiha papkasidan tashqarida`);
      } else {
        errors.push(img);
      }
    }
    if (images.length) this.post({ type: 'attachments', images: images.slice(0, MAX_IMAGES) });
    if (mentions.length) this.post({ type: 'insert_text', text: `${mentions.join(' ')} ` });
    if (errors.length) void vscode.window.showWarningMessage(`HB AI: ${errors.join('; ')}`);
  }

  private async pickAttachments(): Promise<void> {
    const uris = await vscode.window.showOpenDialog({
      canSelectMany: true,
      openLabel: 'Biriktirish',
      defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri,
      filters: { 'Rasmlar va fayllar': ['png', 'jpg', 'jpeg', 'gif', 'webp', '*'] },
    });
    if (uris?.length) this.handleFiles(uris);
  }

  // ---------- ruxsatlar ----------
  postPermissions(open = false, error?: string): void {
    this.post({
      type: 'permissions_state',
      open,
      state: {
        autoApprove: this.policy.autoApprove(),
        session: this.client.permissions.getSessionRules(),
        project: this.policy.projectRules(),
        user: this.policy.userRules(),
        sessionAllowAll: this.client.permissions.getSessionAllowAll(),
        allowAllMode: this.mode() === 'allowAll',
        projectDirectories: this.policy.projectDirectories(),
        userDirectories: this.policy.userDirectories(),
        error,
      },
    });
  }

  async showPermissions(): Promise<void> {
    await this.focus();
    this.postPermissions(true);
  }

  private async addRule(scope: RuleScope, kind: RuleKind, rule: string): Promise<void> {
    const err = scope === 'session' ? this.client.permissions.addSessionRule(kind, rule) : await this.policy.add(scope, kind, rule);
    this.postPermissions(false, err);
    if (!err) this.resolveCoveredPending();
  }

  private async removeRule(scope: RuleScope, kind: RuleKind, rule: string): Promise<void> {
    if (scope === 'session') this.client.permissions.removeSessionRule(kind, rule);
    else await this.policy.remove(scope, kind, rule);
    this.postPermissions();
  }

  private resolvePermission(id: string, decision: PermissionDecision, note?: string): void {
    const resolve = this.pending.get(id);
    if (!resolve) return;
    this.pending.delete(id);
    this.pendingReqs.delete(id);
    resolve(decision);
    void this.diffs.close(id);
    if (note !== undefined) this.post({ type: 'permission_resolved', id, behavior: decision.behavior, note });
    else this.post({ type: 'permission_resolved', id, behavior: decision.behavior });
  }

  /**
   * Yangi qoida (shu suhbatda / doimiy) qo'shilgandan keyin parallel kutayotgan boshqa
   * so'rovlarni qayta baholaydi: endi avtomatik ruxsat olsa — tasdiqlaydi (Claude Code kabi).
   */
  private resolveCoveredPending(): void {
    for (const [id, r] of [...this.pendingReqs]) {
      const policy = this.client.permissions.evaluatePolicy(r.toolName, r.input);
      if (policy.autoAllow) this.resolvePermission(id, { behavior: 'allow', scope: 'once' }, 'qoida bo‘yicha');
      else if (policy.autoDeny) this.resolvePermission(id, { behavior: 'deny', message: 'Ruxsat qoidasi bilan taqiqlangan.' }, 'qoida bo‘yicha');
    }
  }

  /** Editor sarlavhasidagi ✓ / ✕ (diff oynasi). */
  acceptDiff(uri?: vscode.Uri): void {
    const id = this.diffs.activeId(uri);
    if (id) this.resolvePermission(id, { behavior: 'allow', scope: 'once' });
  }

  rejectDiff(uri?: vscode.Uri): void {
    const id = this.diffs.activeId(uri);
    if (id) this.resolvePermission(id, { behavior: 'deny', message: 'Foydalanuvchi diff oynasida rad etdi.' });
  }

  // ---------- checkpoint / rewind ----------
  private checkpointsEnabled(): boolean {
    return cfg().get<boolean>('checkpoints.enabled', true);
  }

  private async rewind(messageId: string): Promise<void> {
    const idx = this.session.messages.findIndex((m) => m.id === messageId && m.role === 'user');
    if (idx < 0) return;
    const turnOrder = this.session.messages.filter((m) => m.role === 'user').map((m) => m.id);
    const files = this.checkpoints.filesSince(this.session.id, messageId, turnOrder);
    const rel = (f: string) => vscode.workspace.asRelativePath(f, false);

    type Item = vscode.QuickPickItem & { id: 'both' | 'chat' | 'files' };
    const items: Item[] = [];
    if (files.length) {
      items.push({
        id: 'both',
        label: '$(discard) Fayllar va suhbatni qaytarish',
        detail: `${files.length} ta fayl shu xabardan oldingi holatga qaytadi, suhbat shu yerdan qisqaradi`,
      });
    }
    items.push({ id: 'chat', label: '$(comment-discussion) Faqat suhbatni qaytarish', detail: 'Fayllar o‘zgarmaydi' });
    if (files.length) {
      items.push({
        id: 'files',
        label: '$(file-code) Faqat fayllarni qaytarish',
        detail: files.slice(0, 6).map(rel).join(', ') + (files.length > 6 ? ` va yana ${files.length - 6} ta` : ''),
      });
    }
    const pick = await vscode.window.showQuickPick(items, {
      title: 'HB AI — shu xabardan oldingi holatga qaytarish',
      placeHolder: files.length ? 'Nimani qaytaramiz?' : 'Bu xabardan keyin HB AI fayl o‘zgartirmagan (Bash o‘zgarishlari kuzatilmaydi)',
    });
    if (!pick) return;
    if (this.busy) await this.stop();

    if (pick.id === 'both' || pick.id === 'files') {
      const r = this.checkpoints.restore(this.session.id, messageId, turnOrder);
      const parts = [`${r.restored.length} ta fayl tiklandi`];
      if (r.deleted.length) parts.push(`${r.deleted.length} ta yangi fayl o‘chirildi`);
      if (r.skipped.length) parts.push(`${r.skipped.length} ta fayl tiklanmadi (katta/binary)`);
      void vscode.window.showInformationMessage(`HB AI: ${parts.join(', ')}.`);
    }
    if (pick.id === 'both' || pick.id === 'chat') {
      const original = this.session.messages[idx]!.content;
      const kept = this.session.messages.slice(0, idx);
      const lastAssistant = [...kept].reverse().find((m) => m.role === 'assistant');
      this.session.messages = kept;
      if (lastAssistant && this.session.sdkSessionId) {
        this.session.resumeAt = lastAssistant.id;
      } else {
        this.session.sdkSessionId = null;
        this.session.resumeAt = null;
      }
      if (kept.length) this.persist();
      else this.store.delete(this.session.id);
      this.post({ type: 'session_loaded', title: kept.length ? this.session.title : 'Yangi suhbat', messages: kept });
      this.post({ type: 'set_input', text: original });
    }
  }

  // ---------- onboarding / ma'lumotlar ----------
  private async finishOnboarding(profile: PermissionProfile, checkUpdates: boolean, includeContext: boolean): Promise<void> {
    const auto =
      profile === 'careful'
        ? { edits: false, commands: false, web: false, mcp: false }
        : profile === 'balanced'
          ? { edits: true, commands: false, web: false, mcp: false }
          : { edits: true, commands: true, web: true, mcp: true };
    await this.policy.setAutoApprove(auto);
    const c = cfg();
    await c.update('permissionMode', 'default', vscode.ConfigurationTarget.Global);
    await c.update('updates.checkOnStartup', checkUpdates, vscode.ConfigurationTarget.Global);
    await c.update('includeEditorContext', includeContext, vscode.ConfigurationTarget.Global);
    await this.ctx.globalState.update(STATE_ONBOARDED, true);
    await this.postInit();
  }

  async showOnboarding(): Promise<void> {
    await this.focus();
    this.post({ type: 'onboarding', hasKey: Boolean(await this.getApiKey()) });
  }

  /** Barcha HB AI ma'lumotlarini o'chiradi (suhbatlar, checkpointlar, qoidalar, kalit). */
  async clearData(confirm = true): Promise<boolean> {
    if (confirm) {
      const ok = await vscode.window.showWarningMessage(
        'HB AI ma’lumotlari o‘chirilsinmi? Barcha suhbatlar, checkpointlar, ruxsat qoidalari va API kalit o‘chadi.',
        { modal: true },
        'O‘chirish',
      );
      if (ok !== 'O‘chirish') return false;
    }
    if (this.busy) await this.stop();
    const root = this.ctx.globalStorageUri.fsPath;
    for (const d of ['sessions', 'checkpoints']) fs.rmSync(path.join(root, d), { recursive: true, force: true });
    this.updater.clearCache();
    await this.policy.clearAll();
    await this.ctx.secrets.delete(SECRET_KEY);
    for (const k of [STATE_ACTIVE_SESSION, LEGACY_STATE_MESSAGES, LEGACY_STATE_SDK_SESSION]) await this.ctx.workspaceState.update(k, undefined);
    await this.ctx.globalState.update(STATE_ONBOARDED, undefined);
    fs.mkdirSync(path.join(root, 'sessions'), { recursive: true });
    this.session = this.blankSession();
    this.client.permissions.resetSessionAllowances();
    await this.postInit();
    if (confirm) void vscode.window.showInformationMessage('HB AI: barcha ma’lumotlar o‘chirildi.');
    return true;
  }

  async uninstall(): Promise<void> {
    const pick = await vscode.window.showWarningMessage(
      'HB AI kengaytmasini o‘chirasizmi?',
      { modal: true, detail: '“Ma’lumotlari bilan” — suhbatlar, checkpointlar, ruxsat qoidalari va API kalit ham o‘chiriladi.' },
      'O‘chirish',
      'Ma’lumotlari bilan o‘chirish',
    );
    if (!pick) return;
    if (pick === 'Ma’lumotlari bilan o‘chirish') await this.clearData(false);
    try {
      await vscode.commands.executeCommand('workbench.extensions.uninstallExtension', this.ctx.extension.id);
    } catch (e) {
      void vscode.window.showErrorMessage(`HB AI o‘chirilmadi: ${(e as Error).message}. Extensions panelidan qo‘lda o‘chiring.`);
      return;
    }
    const r = await vscode.window.showInformationMessage('HB AI o‘chirildi. Oynani qayta yuklang.', 'Qayta yuklash');
    if (r) await vscode.commands.executeCommand('workbench.action.reloadWindow');
  }

  /** "⋯" menyusi — boshqa kengaytmalardagi kabi barcha amallar bir joyda. */
  async showMenu(): Promise<void> {
    type Item = vscode.QuickPickItem & { cmd?: HostCommand | 'permissions' | 'history' | 'clearKey' };
    const items: Item[] = [
      { label: '$(shield) Ruxsatlar va qoidalar', cmd: 'permissions' },
      { label: '$(history) Suhbatlar tarixi', cmd: 'history' },
      { label: '', kind: vscode.QuickPickItemKind.Separator },
      { label: '$(sync) Yangilanishni tekshirish', description: `joriy: ${this.updater.currentVersion}`, cmd: 'checkUpdates' },
      { label: '$(versions) Boshqa versiyani o‘rnatish…', cmd: 'installVersion' },
      { label: '$(github) Release’lar va o‘zgarishlar', cmd: 'openReleases' },
      { label: '', kind: vscode.QuickPickItemKind.Separator },
      { label: '$(clock) Rejalashtirilgan vazifalar (har kuni ertalab…)', cmd: 'schedules' },
      { label: '$(rocket) Boshlang‘ich sozlash', cmd: 'onboarding' },
      { label: '$(key) API kalitni o‘zgartirish', cmd: 'setApiKey' },
      { label: '$(settings-gear) Sozlamalar', cmd: 'openSettings' },
      { label: '', kind: vscode.QuickPickItemKind.Separator },
      { label: '$(trash) Ma’lumotlarni tozalash…', cmd: 'clearData' },
      { label: '$(close) Kengaytmani o‘chirish (Uninstall)…', cmd: 'uninstall' },
    ];
    const pick = await vscode.window.showQuickPick(items, { title: `HB AI ${this.updater.currentVersion}` });
    if (!pick?.cmd) return;
    if (pick.cmd === 'permissions') return this.showPermissions();
    if (pick.cmd === 'history') return this.showHistory();
    await this.runHostCommand(pick.cmd as HostCommand);
  }

  async runHostCommand(c: HostCommand): Promise<void> {
    switch (c) {
      case 'checkUpdates':
        return this.updater.check(true);
      case 'installVersion':
        return this.updater.pickVersion();
      case 'openReleases':
        await vscode.env.openExternal(vscode.Uri.parse(this.updater.releasesUrl()));
        return;
      case 'uninstall':
        return this.uninstall();
      case 'clearData':
        await this.clearData();
        return;
      case 'onboarding':
        return this.showOnboarding();
      case 'schedules':
        await this.scheduler?.manage();
        return;
      case 'menu':
        return this.showMenu();
      case 'setApiKey':
        if (await this.setApiKey()) this.post({ type: 'key_status', hasKey: true });
        return;
      case 'openSettings':
        await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:behzod.hb-ai');
        return;
    }
  }

  // ---------- webview xabarlari ----------
  private async onMessage(m: WebviewMessage): Promise<void> {
    switch (m.type) {
      case 'ready':
        await this.postInit();
        break;
      case 'send':
        await this.runTurn(m.text, m.images ?? [], m.includeContext ?? this.includeContext());
        break;
      case 'stop':
        await this.stop();
        break;
      case 'newChat':
        await this.newChat();
        break;
      case 'setApiKey':
        if (await this.setApiKey()) await this.postInit();
        break;
      case 'listSessions':
        this.sendSessions();
        break;
      case 'openSession':
        await this.openSession(m.id);
        break;
      case 'deleteSession': {
        this.store.delete(m.id);
        this.checkpoints.deleteSession(m.id);
        if (m.id === this.session.id) {
          if (this.busy) await this.stop();
          this.startFresh();
        }
        this.sendSessions();
        break;
      }
      case 'renameSession': {
        const title = makeTitle(m.title);
        const id = m.id || this.session.id; // bo'sh id = joriy suhbat (sarlavhani tahrirlash)
        if (id === this.session.id) {
          this.session.title = title;
          this.post({ type: 'title', title });
          this.persist();
        } else {
          this.store.rename(id, title);
        }
        this.sendSessions();
        break;
      }
      case 'setModel':
        await cfg().update('model', m.model, vscode.ConfigurationTarget.Global);
        break;
      case 'setEffort':
        if (m.effort === 'auto' || (EFFORT_LEVELS as string[]).includes(m.effort)) {
          await cfg().update('effort', m.effort, vscode.ConfigurationTarget.Global);
        }
        break;
      case 'setFastMode':
        await cfg().update('fastMode', m.value, vscode.ConfigurationTarget.Global);
        break;
      case 'setShowThinking':
        await cfg().update('showThinking', m.value, vscode.ConfigurationTarget.Global);
        break;
      case 'setMode':
        if ((MODES as string[]).includes(m.mode)) await cfg().update('permissionMode', m.mode, vscode.ConfigurationTarget.Global);
        break;
      case 'searchFiles':
        this.post({ type: 'files', query: m.query, files: await this.searchFiles(m.query) });
        break;
      case 'openLink':
        if (/^https?:\/\//i.test(m.url)) void vscode.env.openExternal(vscode.Uri.parse(m.url));
        break;
      case 'openFile':
        await this.openFile(m.path);
        break;
      case 'copy':
        await vscode.env.clipboard.writeText(m.text);
        break;
      case 'permission': {
        if (m.behavior === 'deny') {
          this.resolvePermission(m.id, { behavior: 'deny', message: 'Foydalanuvchi rad etdi.' });
          break;
        }
        if (m.addDir) {
          const err = await this.policy.addDirectory('project', m.addDir);
          if (err) void vscode.window.showWarningMessage(`HB AI: papka qo‘shilmadi (${err}). Faqat shu safar ruxsat berildi.`);
          this.resolvePermission(m.id, { behavior: 'allow', scope: 'once' });
          if (!err) {
            this.postPermissions();
            this.resolveCoveredPending();
          }
          break;
        }
        if (m.persist && m.rule) {
          const err = await this.policy.add(m.persist, 'allow', m.rule);
          if (err) void vscode.window.showWarningMessage(`HB AI: qoida saqlanmadi (${err}). Faqat shu safar ruxsat berildi.`);
          else this.postPermissions();
          this.resolvePermission(m.id, { behavior: 'allow', scope: 'once' });
          if (!err) this.resolveCoveredPending();
          break;
        }
        this.resolvePermission(m.id, { behavior: 'allow', scope: m.scope ?? (m.always ? 'session-tool' : 'once'), rule: m.rule });
        if (m.scope && m.scope !== 'once') {
          // Sessiya qoidasi SDK handler'ida (keyingi microtask) qo'shiladi — undan keyin qayta baholaymiz.
          setTimeout(() => {
            this.postPermissions();
            this.resolveCoveredPending();
          }, 0);
        }
        break;
      }
      case 'openDiff':
        if (!(await this.diffs.open(m.id, false))) void vscode.window.showInformationMessage('HB AI: diff mavjud emas.');
        break;
      case 'openToolDiff':
        if (!(await this.diffs.openAfter(`after:${m.toolUseId}`))) {
          void vscode.window.showInformationMessage('HB AI: bu o‘zgarish uchun diff saqlanmagan (oyna qayta yuklangan bo‘lishi mumkin).');
        }
        break;
      case 'rewind':
        await this.rewind(m.messageId);
        break;
      case 'addDirectory': {
        const err = await this.policy.addDirectory(m.scope, m.dir);
        this.postPermissions(false, err);
        if (!err) this.resolveCoveredPending();
        break;
      }
      case 'removeDirectory':
        await this.policy.removeDirectory(m.scope, m.dir);
        this.postPermissions();
        break;
      case 'pickDirectory': {
        const picked = await vscode.window.showOpenDialog({
          canSelectFolders: true,
          canSelectFiles: false,
          canSelectMany: false,
          openLabel: 'Papkani qo‘shish',
        });
        if (picked?.[0]) {
          const err = await this.policy.addDirectory('project', picked[0].fsPath);
          this.postPermissions(false, err);
          if (!err) this.resolveCoveredPending();
        }
        break;
      }
      case 'setSessionAllowAll':
        this.client.permissions.setSessionAllowAll(m.value);
        this.postPermissions();
        if (m.value) this.resolveCoveredPending();
        break;
      case 'getPermissions':
        this.postPermissions(m.open);
        break;
      case 'setAutoApprove':
        await this.policy.setAutoApprove(m.value);
        this.postPermissions();
        break;
      case 'addRule':
        await this.addRule(m.scope, m.kind, m.rule);
        break;
      case 'removeRule':
        await this.removeRule(m.scope, m.kind, m.rule);
        break;
      case 'pickAttachments':
        await this.pickAttachments();
        break;
      case 'dropUris': {
        const uris: vscode.Uri[] = [];
        for (const u of m.uris.slice(0, 20)) {
          try {
            uris.push(vscode.Uri.parse(u, true));
          } catch {
            /* noto'g'ri URI */
          }
        }
        this.handleFiles(uris);
        break;
      }
      case 'setIncludeContext':
        await cfg().update('includeEditorContext', m.value, vscode.ConfigurationTarget.Global);
        break;
      case 'onboardingDone':
        await this.finishOnboarding(m.profile, m.checkUpdates, m.includeContext);
        break;
      case 'hostCommand':
        await this.runHostCommand(m.command);
        break;
    }
  }

  private async searchFiles(query: string): Promise<string[]> {
    const q = query.trim().replace(/[{}[\]*?\\]/g, '');
    const uris = await vscode.workspace.findFiles(q ? `**/*${q}*` : '**/*', '**/{node_modules,.git,dist,out}/**', 20);
    return uris.map((u) => vscode.workspace.asRelativePath(u, false)).sort((a, b) => a.length - b.length);
  }

  private async openFile(p: string): Promise<void> {
    const root = workspaceCwd();
    const clean = p.replace(/#L\d+(-\d+)?$/, '').replace(/:(\d+)(:\d+)?$/, '');
    const abs = path.resolve(path.isAbsolute(clean) ? clean : path.join(root, clean));
    // Webview matni model chiqishidan keladi — faqat loyiha papkasi ichidagi fayllarni ochamiz.
    const rel = path.relative(root, abs);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      void vscode.window.showWarningMessage('HB AI: loyiha papkasidan tashqaridagi fayl ochilmaydi.');
      return;
    }
    try {
      await vscode.window.showTextDocument(vscode.Uri.file(abs), { preview: true });
    } catch {
      void vscode.window.showWarningMessage(`HB AI: fayl ochilmadi: ${p}`);
    }
  }

  // ---------- turn ----------
  /**
   * Rejalashtirilgan vazifani yangi suhbatda ishga tushiradi. Band bo'lsa yoki kalit yo'q bo'lsa — false.
   * Tugagach (yoki ruxsat kerak bo'lsa) VS Code xabarnomasi chiqadi.
   */
  async runScheduled(task: ScheduledTask): Promise<boolean> {
    if (this.busy || this.scheduledRun) return false;
    if (!(await this.getApiKey())) {
      void vscode.window.showWarningMessage(`HB AI: “${task.name}” ishga tushmadi — API kalit kiritilmagan.`);
      return true;
    }
    await this.newChat();
    this.scheduledRun = task.name;
    const before = this.session.messages.length;
    const prompt = [
      `[Rejalashtirilgan vazifa: “${task.name}”, ${new Date().toLocaleString()}]`,
      task.prompt,
      '',
      'Bu vazifa avtomatik ishga tushirildi — foydalanuvchi hozir kuzatmayotgan bo‘lishi mumkin. Savol berma; oxirida qisqa xulosa yoz (nima topildi yoki “yangilik yo‘q”).',
    ].join('\n');
    try {
      await this.runTurn(prompt, [], false, `⏰ ${task.name}`);
    } finally {
      this.scheduledRun = null;
    }
    const answer = [...this.session.messages.slice(before)].reverse().find((m) => m.role === 'assistant')?.content ?? '';
    const summary = answer.replace(/[#*`>_]/g, '').replace(/\s+/g, ' ').trim();
    const pick = await vscode.window.showInformationMessage(
      `HB AI ⏰ “${task.name}” bajarildi${summary ? `: ${summary.slice(0, 160)}${summary.length > 160 ? '…' : ''}` : ''}`,
      'Ochish',
    );
    if (pick) await this.focus();
    return true;
  }

  private async runTurn(text: string, rawImages: ImageAttachment[], includeContext: boolean, titleOverride?: string): Promise<void> {
    const prompt = text.trim();
    if (!prompt || this.busy) return;

    let apiKey = await this.getApiKey();
    if (!apiKey) {
      if (!(await this.setApiKey())) return;
      apiKey = await this.getApiKey();
    }
    if (!apiKey) return;

    const images = rawImages
      .filter((i) => Object.values(IMAGE_TYPES).includes(i.mediaType) && typeof i.data === 'string' && i.data.length <= (MAX_IMAGE_BYTES * 4) / 3 + 16)
      .slice(0, MAX_IMAGES);

    const cwd = workspaceCwd();
    this.client.setProjectRoot(cwd);

    const ectx = includeContext ? editorContext() : null;
    const contextLabels = [...(ectx ? [`📄 ${ectx.label}`] : []), ...images.map((i) => `🖼 ${i.name}`)];
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: prompt,
      createdAt: Date.now(),
      ...(contextLabels.length ? { context: contextLabels } : {}),
    };
    if (this.session.messages.length === 0) {
      this.session.title = titleOverride ?? makeTitle(prompt);
      this.session.createdAt = userMsg.createdAt;
      this.post({ type: 'title', title: this.session.title });
    }
    this.session.messages.push(userMsg);
    this.session.model = this.model();
    this.persist();
    this.post({ type: 'user_message', message: userMsg });

    this.busy = true;
    this.post({ type: 'busy', busy: true });
    const useCheckpoints = this.checkpointsEnabled();
    if (useCheckpoints) this.checkpoints.begin(this.session.id, userMsg.id);

    try {
      await this.client.runTurn({
        prompt: ectx ? `${ectx.prompt}${prompt}` : prompt,
        images,
        cwd,
        model: this.model(),
        effort: this.effectiveEffort(),
        showThinking: cfg().get<boolean>('showThinking', true),
        fastMode: cfg().get<boolean>('fastMode', false) && this.currentModelInfo()?.fastMode === true,
        // 'allowAll' — HB AI'ning o'z rejimi; SDK'ga oddiy 'default' yuboriladi, qarorni PermissionManager qiladi.
        permissionMode: this.mode() === 'allowAll' ? 'default' : (this.mode() as 'default' | 'acceptEdits' | 'plan'),
        additionalDirectories: this.policy.additionalDirectories(),
        resumeSdkSessionId: this.session.sdkSessionId,
        resumeSessionAt: this.session.resumeAt ?? null,
        apiKey,
        onEvent: (ev) => this.onAgentEvent(ev),
        onPermissionRequest: (req) => this.askPermission(req),
        onBeforeFileChange: (_tool, input, toolUseId) => {
          const fp = input['file_path'] ?? input['notebook_path'];
          if (typeof fp !== 'string' || !fp) return;
          const abs = path.resolve(cwd, fp);
          if (useCheckpoints) this.checkpoints.snapshot(abs);
          const before = readSnapshot(abs);
          if (!before.skipped) {
            this.diffs.prepareAfter(`after:${toolUseId}`, abs, before.content ?? '');
            this.diffs.trim();
          }
        },
      });
    } finally {
      this.checkpoints.end();
      this.syncModelsFromSdk();
      this.busy = false;
      this.persist();
      this.post({ type: 'busy', busy: false });
    }
  }

  private askPermission(req: PendingPermissionRequest): Promise<PermissionDecision> {
    const { resolve: sdkResolve, rawInput, ...serializable } = req;
    const cwd = workspaceCwd();
    const diffAvailable = Boolean(rawInput && EDIT_TOOLS.has(req.toolName) && this.diffs.prepare(req.id, req.toolName, rawInput, cwd));
    return new Promise<PermissionDecision>((resolve) => {
      if (rawInput) this.pendingReqs.set(req.id, { toolName: req.toolName, input: rawInput });
      this.pending.set(req.id, (d) => {
        sdkResolve(d);
        resolve(d);
      });
      this.post({ type: 'permission', request: { ...serializable, diffAvailable } });
      if (this.scheduledRun) {
        const name = this.scheduledRun;
        void vscode.window
          .showWarningMessage(`HB AI ⏰ “${name}” ruxsat kutmoqda: ${req.toolName} — ${req.summary.slice(0, 80)}`, 'Ochish')
          .then((p) => p && this.focus());
      }
      if (diffAvailable && cfg().get<boolean>('diff.autoOpen', true)) void this.diffs.open(req.id, true);
    });
  }

  private onAgentEvent(ev: NormalizedAgentEvent): void {
    if (ev.type === 'permission_requested') return;
    if (ev.type === 'session_started') {
      this.session.sdkSessionId = ev.sdkSessionId;
      this.session.resumeAt = null; // rewind nuqtasi ishlatildi
    }
    if (ev.type === 'assistant_message') {
      this.session.messages.push({ id: ev.uuid, role: 'assistant', content: ev.text, createdAt: Date.now() });
      this.persist();
    }
    this.post({ type: 'event', event: ev });
  }

  private html(webview: vscode.Webview, mediaRoot: vscode.Uri): string {
    const nonce = crypto.randomBytes(16).toString('hex');
    const script = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'webview.js'));
    const style = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'webview.css'));
    const csp = `default-src 'none'; style-src ${webview.cspSource}; img-src ${webview.cspSource} data:; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none';`;
    const icon = (d: string) =>
      `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
    return `<!DOCTYPE html>
<html lang="uz"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${style}"><title>HB AI</title></head>
<body>
<div id="app">
  <header>
    <span class="logo" aria-hidden="true">✻</span>
    <span id="title" class="title" title="Qayta nomlash uchun ikki marta bosing">Yangi suhbat</span>
    <div class="spacer"></div>
    <button id="perm-btn" class="icon" title="Ruxsatlar va qoidalar" aria-label="Ruxsatlar va qoidalar">${icon('<path d="M8 1.8 3 3.6v4c0 3 2.2 5.4 5 6.6 2.8-1.2 5-3.6 5-6.6v-4z"/>')}</button>
    <button id="history" class="icon" title="Suhbatlar tarixi" aria-label="Suhbatlar tarixi">${icon('<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/>')}</button>
    <button id="new" class="icon" title="Yangi suhbat" aria-label="Yangi suhbat">${icon('<path d="M8 3v10M3 8h10"/>')}</button>
    <button id="more" class="icon" title="Boshqa amallar (yangilash, versiyalar, o‘chirish…)" aria-label="Boshqa amallar">${icon('<circle cx="3.5" cy="8" r=".6"/><circle cx="8" cy="8" r=".6"/><circle cx="12.5" cy="8" r=".6"/>')}</button>
  </header>
  <div id="notice" class="notice" hidden></div>
  <section id="onboarding" class="panel onboarding" hidden></section>
  <section id="perm-panel" class="panel" hidden>
    <div class="panel-head"><span class="panel-title">Ruxsatlar va qoidalar</span><div class="spacer"></div><button id="perm-close" class="icon" title="Yopish" aria-label="Yopish">✕</button></div>
    <div id="perm-body" class="perm-body"></div>
  </section>
  <section id="history-panel" class="panel" hidden>
    <div class="panel-head">
      <input id="history-search" type="text" placeholder="Suhbatlarni qidirish…" aria-label="Suhbatlarni qidirish">
      <button id="history-close" class="icon" title="Yopish" aria-label="Yopish">✕</button>
    </div>
    <div id="history-list" class="history-list"></div>
  </section>
  <section id="empty" class="empty" hidden>
    <div class="empty-logo">✻</div>
    <h1>HB AI</h1>
    <p class="muted">Loyihangiz bilan ishlashga tayyorman</p>
    <div class="suggestions">
      <button class="suggestion" data-text="Bu loyiha nima qiladi? Tuzilmasini qisqacha tushuntir.">Loyihani tushuntir</button>
      <button class="suggestion" data-text="Loyihadagi kodni ko‘rib chiq va muammolarni top.">Kodni ko‘rib chiq</button>
      <button class="suggestion" data-text="Testlarni ishga tushir va xatolarni tuzat.">Testlarni ishga tushir</button>
    </div>
  </section>
  <div class="main-wrap">
    <main id="messages"></main>
    <button id="tobottom" class="round tobottom" title="Pastga" aria-label="Pastga" hidden>↓</button>
  </div>
  <footer>
    <div id="usage" class="muted"></div>
    <div class="composer" id="composer">
      <div id="menu" class="menu" role="listbox" hidden></div>
      <div id="attachments" class="attachments" hidden></div>
      <textarea id="input" rows="1" aria-label="Xabar" placeholder="HB AI ga yozing…  (/ buyruqlar, @ fayllar, rasmni joylashtiring)"></textarea>
      <div class="composer-bar">
        <button id="attach" class="icon" title="Rasm yoki fayl biriktirish" aria-label="Biriktirish">${icon('<path d="M13.5 7.5 8 13a3.5 3.5 0 0 1-5-5l6-6a2.3 2.3 0 0 1 3.3 3.3L6.5 11.1a1.2 1.2 0 0 1-1.7-1.7L10 4.3"/>')}</button>
        <button id="mode" class="chip" title="Ruxsat rejimi (Shift+Tab)" aria-haspopup="listbox"></button>
        <button id="model" class="chip" title="Modelni almashtirish" aria-haspopup="listbox"></button>
        <button id="ctx" class="chip ctx" title="Ochiq fayl / belgilangan kod xabarga qo‘shiladi (bosib o‘chirish)" hidden></button>
        <div class="spacer"></div>
        <button id="send" class="round" title="Yuborish" aria-label="Yuborish">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5"/></svg>
        </button>
        <button id="stop" class="round" title="To‘xtatish (Esc)" aria-label="To‘xtatish" hidden>
          <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><rect x="3" y="3" width="10" height="10" rx="2"/></svg>
        </button>
      </div>
    </div>
  </footer>
</div>
<script nonce="${nonce}" src="${script}"></script>
</body></html>`;
  }
}

/**
 * .vsix Windows'da yig'ilganda native `claude` binary'si bajarish huquqisiz (0644) tushadi.
 * macOS/Linux'da spawn EACCES bilan yiqiladi, shuning uchun ishga tushishda huquqni tuzatamiz.
 */
function ensureNativeBinaryExecutable(ctx: vscode.ExtensionContext): void {
  if (process.platform === 'win32') return;
  const base = path.join(ctx.extensionPath, 'node_modules', '@anthropic-ai');
  const candidates = [`claude-agent-sdk-${process.platform}-${process.arch}`, `claude-agent-sdk-${process.platform}-${process.arch}-musl`];
  for (const dir of candidates) {
    const bin = path.join(base, dir, 'claude');
    try {
      if (fs.existsSync(bin)) fs.chmodSync(bin, 0o755);
    } catch {
      /* huquq o'zgarmasa SDK o'zi aniq xato beradi */
    }
  }
}

export function activate(ctx: vscode.ExtensionContext): void {
  ensureNativeBinaryExecutable(ctx);
  const diffs = new DiffViewer();
  const updater = new Updater(ctx);
  const provider = new ChatProvider(ctx, diffs, updater);
  const reg = (id: string, fn: (...args: never[]) => unknown) => vscode.commands.registerCommand(id, fn);
  ctx.subscriptions.push(
    vscode.window.registerWebviewViewProvider('hbAi.chatView', provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.workspace.registerTextDocumentContentProvider(PROPOSED_SCHEME, diffs),
    vscode.workspace.registerTextDocumentContentProvider(ORIGINAL_SCHEME, diffs),
    reg('hbAi.newChat', () => provider.newChat()),
    reg('hbAi.history', () => provider.showHistory()),
    reg('hbAi.setApiKey', () => provider.setApiKey()),
    reg('hbAi.clearApiKey', () => provider.clearApiKey()),
    reg('hbAi.stop', () => provider.stop()),
    reg('hbAi.permissions', () => provider.showPermissions()),
    reg('hbAi.checkUpdates', () => updater.check(true)),
    reg('hbAi.installVersion', () => updater.pickVersion()),
    reg('hbAi.openReleases', () => vscode.env.openExternal(vscode.Uri.parse(updater.releasesUrl()))),
    reg('hbAi.onboarding', () => provider.showOnboarding()),
    reg('hbAi.clearData', () => provider.clearData()),
    reg('hbAi.uninstall', () => provider.uninstall()),
    reg('hbAi.menu', () => provider.showMenu()),
    reg('hbAi.schedules', () => scheduler.manage()),
    reg('hbAi.insertSelection', () => provider.insertSelection()),
    reg('hbAi.diff.accept', (uri?: vscode.Uri) => provider.acceptDiff(uri)),
    reg('hbAi.diff.reject', (uri?: vscode.Uri) => provider.rejectDiff(uri)),
  );
  void updater.checkOnStartup();
  const scheduler = new Scheduler(ctx, (t) => provider.runScheduled(t));
  provider.scheduler = scheduler;
  scheduler.start();
  ctx.subscriptions.push(scheduler);
}

export function deactivate(): void {}
