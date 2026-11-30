import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as vscode from 'vscode';
import { BehzodAgentClient } from '../../src/agent/client.js';
import type {
  ChatMessage,
  NormalizedAgentEvent,
  PendingPermissionRequest,
  PermissionDecision,
} from '../../src/app/types.js';
import { DEFAULT_MODELS } from '../../src/app/types.js';
import type { HostMessage, ModelOption, PermissionModeId, StoredSession, WebviewMessage } from './protocol.js';
import { SessionStore } from './sessionStore.js';

const SECRET_KEY = 'hbAi.apiKey';
const LEGACY_STATE_MESSAGES = 'hbAi.messages';
const LEGACY_STATE_SDK_SESSION = 'hbAi.sdkSessionId';
const STATE_ACTIVE_SESSION = 'hbAi.activeSessionId';
const MODES: PermissionModeId[] = ['default', 'acceptEdits', 'plan'];

function workspaceCwd(): string {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? os.homedir();
}

function makeTitle(text: string): string {
  const one = text.replace(/\s+/g, ' ').trim();
  if (!one) return 'Yangi suhbat';
  return one.length > 60 ? `${one.slice(0, 57)}…` : one;
}

class ChatProvider implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private readonly client: BehzodAgentClient;
  private readonly store: SessionStore;
  private busy = false;
  /** Joriy suhbat; birinchi xabar yuborilganda diskka saqlanadi. */
  private session: StoredSession;
  private readonly pending = new Map<string, (d: PermissionDecision) => void>();

  constructor(private readonly ctx: vscode.ExtensionContext) {
    this.client = new BehzodAgentClient(workspaceCwd());
    this.store = new SessionStore(path.join(ctx.globalStorageUri.fsPath, 'sessions'));
    this.migrateLegacy();
    this.session = this.loadInitialSession();
    ctx.subscriptions.push(
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('hbAi.model')) {
          this.post({ type: 'model_changed', model: this.model(), models: this.models() });
        }
        if (e.affectsConfiguration('hbAi.permissionMode')) {
          this.post({ type: 'mode_changed', mode: this.mode() });
        }
      }),
    );
  }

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
    return vscode.workspace.getConfiguration('hbAi').get<string>('model', 'sonnet');
  }

  private models(): ModelOption[] {
    const list: ModelOption[] = DEFAULT_MODELS.map((m) => ({ id: m.id, label: m.label, description: m.description }));
    const cur = this.model();
    if (!list.some((m) => m.id === cur)) list.push({ id: cur, label: cur, description: 'Maxsus model ID' });
    return list;
  }

  private mode(): PermissionModeId {
    const m = vscode.workspace.getConfiguration('hbAi').get<string>('permissionMode', 'default');
    return (MODES as string[]).includes(m) ? (m as PermissionModeId) : 'default';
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
      mode: this.mode(),
      cwd: workspaceCwd(),
      hasKey: Boolean(await this.getApiKey()),
      busy: this.busy,
    });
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

  async newChat(): Promise<void> {
    if (this.busy) await this.stop();
    this.persist(); // joriy suhbat o'chmaydi, tarixda qoladi
    this.session = this.blankSession();
    void this.ctx.workspaceState.update(STATE_ACTIVE_SESSION, undefined);
    this.post({ type: 'reset' });
  }

  async openSession(id: string): Promise<void> {
    if (id === this.session.id) return;
    if (this.busy) await this.stop();
    const found = this.store.get(id);
    if (!found) return;
    this.persist();
    this.session = found;
    void this.ctx.workspaceState.update(STATE_ACTIVE_SESSION, id);
    this.post({ type: 'session_loaded', title: found.title, messages: found.messages });
  }

  async showHistory(): Promise<void> {
    await vscode.commands.executeCommand('hbAi.chatView.focus');
    this.sendSessions(true);
  }

  async stop(): Promise<void> {
    for (const resolve of this.pending.values()) {
      resolve({ behavior: 'deny', message: 'To‘xtatildi.' });
    }
    this.pending.clear();
    await this.client.interrupt();
  }

  private async onMessage(m: WebviewMessage): Promise<void> {
    switch (m.type) {
      case 'ready':
        await this.postInit();
        break;
      case 'send':
        await this.runTurn(m.text);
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
        if (m.id === this.session.id) {
          if (this.busy) await this.stop();
          this.session = this.blankSession();
          void this.ctx.workspaceState.update(STATE_ACTIVE_SESSION, undefined);
          this.post({ type: 'reset' });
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
        await vscode.workspace.getConfiguration('hbAi').update('model', m.model, vscode.ConfigurationTarget.Global);
        break;
      case 'setMode':
        if ((MODES as string[]).includes(m.mode)) {
          await vscode.workspace
            .getConfiguration('hbAi')
            .update('permissionMode', m.mode, vscode.ConfigurationTarget.Global);
        }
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
        const resolve = this.pending.get(m.id);
        if (resolve) {
          this.pending.delete(m.id);
          resolve(
            m.behavior === 'allow'
              ? { behavior: 'allow', alwaysAllowTool: m.always }
              : { behavior: 'deny', message: 'Foydalanuvchi rad etdi.' },
          );
        }
        break;
      }
    }
  }

  private async searchFiles(query: string): Promise<string[]> {
    const q = query.trim().replace(/[{}[\]*?\\]/g, '');
    const uris = await vscode.workspace.findFiles(q ? `**/*${q}*` : '**/*', '**/{node_modules,.git,dist,out}/**', 20);
    return uris.map((u) => vscode.workspace.asRelativePath(u, false)).sort((a, b) => a.length - b.length);
  }

  private async openFile(p: string): Promise<void> {
    const root = workspaceCwd();
    const abs = path.resolve(path.isAbsolute(p) ? p : path.join(root, p));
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

  private async runTurn(text: string): Promise<void> {
    const prompt = text.trim();
    if (!prompt || this.busy) return;

    let apiKey = await this.getApiKey();
    if (!apiKey) {
      if (!(await this.setApiKey())) return;
      apiKey = await this.getApiKey();
    }
    if (!apiKey) return;

    const cwd = workspaceCwd();
    this.client.setProjectRoot(cwd);

    const userMsg: ChatMessage = { id: crypto.randomUUID(), role: 'user', content: prompt, createdAt: Date.now() };
    if (this.session.messages.length === 0) {
      this.session.title = makeTitle(prompt);
      this.session.createdAt = userMsg.createdAt;
      this.post({ type: 'title', title: this.session.title });
    }
    this.session.messages.push(userMsg);
    this.session.model = this.model();
    this.persist();
    this.post({ type: 'user_message', message: userMsg });

    this.busy = true;
    this.post({ type: 'busy', busy: true });

    try {
      await this.client.runTurn({
        prompt,
        cwd,
        model: this.model(),
        permissionMode: this.mode(),
        resumeSdkSessionId: this.session.sdkSessionId,
        apiKey,
        onEvent: (ev) => this.onAgentEvent(ev),
        onPermissionRequest: (req) => this.askPermission(req),
      });
    } finally {
      this.busy = false;
      this.persist();
      this.post({ type: 'busy', busy: false });
    }
  }

  private askPermission(req: PendingPermissionRequest): Promise<PermissionDecision> {
    const { resolve: sdkResolve, ...serializable } = req;
    return new Promise<PermissionDecision>((resolve) => {
      this.pending.set(req.id, (d) => {
        sdkResolve(d);
        resolve(d);
      });
      this.post({ type: 'permission', request: serializable });
    });
  }

  private onAgentEvent(ev: NormalizedAgentEvent): void {
    if (ev.type === 'permission_requested') return;
    if (ev.type === 'session_started') this.session.sdkSessionId = ev.sdkSessionId;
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
    const csp = `default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none';`;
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
    <button id="history" class="icon" title="Suhbatlar tarixi" aria-label="Suhbatlar tarixi">
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/></svg>
    </button>
    <button id="new" class="icon" title="Yangi suhbat" aria-label="Yangi suhbat">
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M8 3v10M3 8h10"/></svg>
    </button>
  </header>
  <div id="notice" class="notice" hidden></div>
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
    <div class="composer">
      <div id="menu" class="menu" role="listbox" hidden></div>
      <textarea id="input" rows="1" aria-label="Xabar" placeholder="HB AI ga yozing…  (/ buyruqlar, @ fayllar)"></textarea>
      <div class="composer-bar">
        <button id="mode" class="chip" title="Ruxsat rejimi" aria-haspopup="listbox"></button>
        <button id="model" class="chip" title="Modelni almashtirish" aria-haspopup="listbox"></button>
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
  const provider = new ChatProvider(ctx);
  ctx.subscriptions.push(
    vscode.window.registerWebviewViewProvider('hbAi.chatView', provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('hbAi.newChat', () => provider.newChat()),
    vscode.commands.registerCommand('hbAi.history', () => provider.showHistory()),
    vscode.commands.registerCommand('hbAi.setApiKey', () => provider.setApiKey()),
    vscode.commands.registerCommand('hbAi.clearApiKey', () => provider.clearApiKey()),
    vscode.commands.registerCommand('hbAi.stop', () => provider.stop()),
  );
}

export function deactivate(): void {}
