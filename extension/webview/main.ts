import type { ChatMessage, DiffPreview } from '../../src/app/types.js';
import type { AutoApprove } from '../../src/agent/permissions.js';
import type { RuleKind, RuleSet } from '../../src/agent/rules.js';
import type {
  EffortChoice,
  HostCommand,
  ModelState,
  HostMessage,
  ImageAttachment,
  ModelOption,
  PermissionModeId,
  PermissionProfile,
  PermissionsState,
  RuleScope,
  SerializablePermission,
  SessionMeta,
  WebviewMessage,
} from '../src/protocol.js';
import { esc, renderMarkdown } from './markdown.js';

interface VsCodeApi {
  postMessage(msg: WebviewMessage): void;
}
declare function acquireVsCodeApi(): VsCodeApi;
const vscode = acquireVsCodeApi();

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const appEl = $<HTMLElement>('app');
const messagesEl = $<HTMLElement>('messages');
const inputEl = $<HTMLTextAreaElement>('input');
const sendBtn = $<HTMLButtonElement>('send');
const stopBtn = $<HTMLButtonElement>('stop');
const newBtn = $<HTMLButtonElement>('new');
const modelBtn = $<HTMLButtonElement>('model');
const modeBtn = $<HTMLButtonElement>('mode');
const usageEl = $<HTMLElement>('usage');
const noticeEl = $<HTMLElement>('notice');
const titleEl = $<HTMLElement>('title');
const emptyEl = $<HTMLElement>('empty');
const historyBtn = $<HTMLButtonElement>('history');
const historyPanel = $<HTMLElement>('history-panel');
const historyList = $<HTMLElement>('history-list');
const historySearch = $<HTMLInputElement>('history-search');
const historyClose = $<HTMLButtonElement>('history-close');
const menuEl = $<HTMLElement>('menu');
const toBottomBtn = $<HTMLButtonElement>('tobottom');
const permBtn = $<HTMLButtonElement>('perm-btn');
const moreBtn = $<HTMLButtonElement>('more');
const permPanel = $<HTMLElement>('perm-panel');
const permBody = $<HTMLElement>('perm-body');
const permClose = $<HTMLButtonElement>('perm-close');
const onboardingEl = $<HTMLElement>('onboarding');
const attachBtn = $<HTMLButtonElement>('attach');
const attachmentsEl = $<HTMLElement>('attachments');
const ctxBtn = $<HTMLButtonElement>('ctx');
const composerEl = $<HTMLElement>('composer');

const DEFAULT_TITLE = 'Yangi suhbat';
const EDIT_TOOL_NAMES = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

const MODE_LABELS: Record<PermissionModeId, { label: string; desc: string }> = {
  default: { label: 'Ruxsat so‘rash', desc: 'Har bir amal uchun so‘raydi' },
  acceptEdits: { label: 'Tahrirni avto', desc: 'Fayl tahrirlarini avtomatik qabul qiladi' },
  plan: { label: 'Reja rejimi', desc: 'Faqat o‘qiydi va reja tuzadi' },
  allowAll: { label: 'Hammasiga ruxsat', desc: 'So‘ramaydi (xavfli buyruqlar va loyihadan tashqariga yozish bundan mustasno)' },
};
const MODE_ORDER: PermissionModeId[] = ['default', 'acceptEdits', 'allowAll', 'plan'];

const COMMANDS = [
  { id: 'new', label: '/new', desc: 'Yangi suhbat boshlash' },
  { id: 'clear', label: '/clear', desc: 'Suhbatni tozalash (yangi suhbat)' },
  { id: 'history', label: '/history', desc: 'Suhbatlar tarixi' },
  { id: 'model', label: '/model', desc: 'Modelni almashtirish' },
  { id: 'mode', label: '/mode', desc: 'Ruxsat rejimini almashtirish' },
  { id: 'permissions', label: '/permissions', desc: 'Ruxsatlar va qoidalar' },
  { id: 'attach', label: '/attach', desc: 'Rasm yoki fayl biriktirish' },
  { id: 'update', label: '/update', desc: 'Yangilanishni tekshirish' },
  { id: 'versions', label: '/versions', desc: 'Boshqa versiyani o‘rnatish' },
  { id: 'schedule', label: '/schedule', desc: 'Rejalashtirilgan vazifalar (masalan har kuni 09:00 da review)' },
  { id: 'settings', label: '/settings', desc: 'Boshlang‘ich sozlash (ruxsat profili va h.k.)' },
  { id: 'help', label: '/help', desc: 'Yordam' },
];

// ---------- holat ----------
let models: ModelOption[] = [];
let currentModel = '';
let modelState: ModelState | null = null;
let thinkingBlock: { el: HTMLDetailsElement; body: HTMLElement; text: string } | null = null;

const EFFORT_INFO: Record<string, string> = {
  auto: 'Model o‘zi tanlaydi (sukut)',
  low: 'Tez va tejamkor — oddiy savollar',
  medium: 'Muvozanatli',
  high: 'Chuqurroq o‘ylaydi',
  xhigh: 'Coding va agent ishlari uchun eng yaxshisi',
  max: 'Eng chuqur — eng qiyin masalalar (sekin, qimmat)',
};
let currentMode: PermissionModeId = 'default';
let busy = false;
let hasMessages = false;
let stick = true; // pastga yopishib turish (foydalanuvchi yuqoriga skroll qilsa o'chadi)
let sessions: SessionMeta[] = [];
let activeSessionId: string | null = null;
let awaitingList = false;
let pendingImages: ImageAttachment[] = [];
let includeContext = true;
let ctxLabel: string | null = null;
let permState: PermissionsState | null = null;
let hasKeyNow = false;

let streamingEl: HTMLElement | null = null;
let streamingBody: HTMLElement | null = null;
let streamingText = '';
let thinkingEl: HTMLElement | null = null;
let currentGroup: ToolGroup | null = null;
let todoEl: HTMLElement | null = null;
interface PendingPerm {
  el: HTMLElement;
  id: string;
  req: SerializablePermission;
}
/** Klaviatura boshqaradigan (faol) karta. */
let pendingPermEl: PendingPerm | null = null;
/** Barcha javob kutayotgan kartalar — agent bir nechta tool'ni parallel so'rashi mumkin. */
const pendingPerms = new Map<string, PendingPerm>();

interface ToolGroup {
  el: HTMLElement;
  body: HTMLElement;
  head: HTMLButtonElement;
  count: number;
  userToggled: boolean;
}
interface ToolState {
  id: string;
  el: HTMLElement;
  name: string;
  summary: string;
  filePath?: string;
  input?: Record<string, unknown>;
  output?: string;
  diff?: DiffPreview;
  status: 'running' | 'done' | 'failed';
}
const tools = new Map<string, ToolState>();
const earlyInputs = new Map<string, Record<string, unknown>>();
const rawText = new WeakMap<HTMLElement, string>();

// ---------- yordamchilar ----------
function syncEmpty(): void {
  const hasContent = messagesEl.querySelector(':scope > :not(.thinking)') !== null;
  emptyEl.hidden = hasContent || appEl.classList.contains('show-panel');
}

function isNearBottom(): boolean {
  return messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 48;
}

function scrollDown(force = false): void {
  if (force) stick = true;
  if (stick) messagesEl.scrollTop = messagesEl.scrollHeight;
  toBottomBtn.hidden = stick;
  syncEmpty();
}

function appendEl(el: HTMLElement, parent: HTMLElement = messagesEl): void {
  if (parent === messagesEl && thinkingEl?.parentElement === messagesEl) messagesEl.insertBefore(el, thinkingEl);
  else parent.appendChild(el);
}

function autoGrow(): void {
  inputEl.style.height = 'auto';
  inputEl.style.height = `${inputEl.scrollHeight}px`;
}

function shortModel(m: string): string {
  const found = models.find((x) => x.id === m);
  const label = found?.label ?? m;
  return label.replace(/^Claude\s+/i, '').replace(/\s*\((Default|recommended)\)/i, '');
}

function currentModelOption(): ModelOption | undefined {
  return models.find((m) => m.id === currentModel) ?? models.find((m) => m.resolvedModel === currentModel);
}

function effortSupported(e: EffortChoice): boolean {
  if (e === 'auto') return true;
  const ef = currentModelOption()?.efforts;
  return !ef || ef.includes(e);
}

function renderChips(): void {
  const st = modelState;
  const parts = [shortModel(currentModel)];
  if (st && st.effort !== 'auto' && effortSupported(st.effort)) parts.push(st.effort);
  const fast = st?.fastMode && currentModelOption()?.fastMode ? ' ⚡' : '';
  modelBtn.textContent = `${parts.join(' · ')}${fast} ▾`;
  modelBtn.title = 'Model, effort (fikrlash chuqurligi), fast mode';
  modeBtn.textContent = `${MODE_LABELS[currentMode].label} ▾`;
}

function addSystem(markdown: string): void {
  const el = document.createElement('div');
  el.className = 'msg system';
  el.innerHTML = renderMarkdown(markdown);
  appendEl(el);
  scrollDown();
}

// ---------- xabarlar ----------
function addBubble(
  role: ChatMessage['role'],
  text: string,
  opts: { id?: string; context?: string[] } = {},
): { root: HTMLElement; body: HTMLElement } {
  const root = document.createElement('div');
  root.className = `msg ${role}`;
  if (opts.context?.length) {
    const chips = document.createElement('div');
    chips.className = 'msg-ctx';
    chips.innerHTML = opts.context.map((c) => `<span class="ctx-chip">${esc(c)}</span>`).join('');
    root.appendChild(chips);
  }
  const body = document.createElement('div');
  body.className = 'md';
  body.innerHTML = role === 'user' ? esc(text).replace(/\n/g, '<br>') : renderMarkdown(text);
  root.appendChild(body);
  if (role === 'user' && opts.id) {
    const rw = document.createElement('button');
    rw.className = 'msg-rewind icon';
    rw.title = 'Shu xabardan oldingi holatga qaytarish (fayllar va/yoki suhbat)';
    rw.setAttribute('aria-label', 'Qaytarish');
    rw.textContent = '↶';
    rw.dataset['rewind'] = opts.id;
    root.appendChild(rw);
  }
  if (role !== 'system') {
    const copy = document.createElement('button');
    copy.className = 'msg-copy icon';
    copy.title = 'Nusxa olish';
    copy.setAttribute('aria-label', 'Nusxa olish');
    copy.textContent = '⧉';
    copy.dataset['msgCopy'] = '1';
    root.appendChild(copy);
  }
  rawText.set(root, text);
  appendEl(root);
  scrollDown();
  return { root, body };
}

function updateThinking(): void {
  const want = busy && !streamingEl && !pendingPermEl && !thinkingBlock;
  if (want && !thinkingEl) {
    thinkingEl = document.createElement('div');
    thinkingEl.className = 'thinking';
    thinkingEl.innerHTML = '<span class="logo-spin">✻</span> O‘ylamoqda…';
    messagesEl.appendChild(thinkingEl);
    scrollDown();
  } else if (want && thinkingEl && thinkingEl.nextSibling) {
    messagesEl.appendChild(thinkingEl); // doim eng pastda
  } else if (!want && thinkingEl) {
    thinkingEl.remove();
    thinkingEl = null;
  }
}

function endThinking(): void {
  if (!thinkingBlock) return;
  thinkingBlock.el.open = false;
  thinkingBlock.el.classList.remove('live');
  const summary = thinkingBlock.el.querySelector('summary');
  if (summary) summary.textContent = '💭 Fikrlash';
  thinkingBlock = null;
}

function addThinking(text: string): void {
  if (!thinkingBlock) {
    currentGroup = null;
    const el = document.createElement('details');
    el.className = 'thinking-block live';
    el.open = true;
    el.innerHTML = '<summary>💭 O‘ylamoqda…</summary><div class="tb-body"></div>';
    appendEl(el);
    thinkingBlock = { el, body: el.querySelector<HTMLElement>('.tb-body')!, text: '' };
    updateThinking();
  }
  thinkingBlock.text += text;
  thinkingBlock.body.textContent = thinkingBlock.text;
  thinkingBlock.body.scrollTop = thinkingBlock.body.scrollHeight;
  scrollDown();
}

function endStreaming(): void {
  streamingEl?.classList.remove('streaming');
  streamingEl = null;
  streamingBody = null;
  streamingText = '';
}

// ---------- tool kartalari ----------
function newGroup(): ToolGroup {
  const el = document.createElement('div');
  el.className = 'tool-group single';
  const head = document.createElement('button');
  head.className = 'group-head';
  const body = document.createElement('div');
  body.className = 'group-body';
  el.append(head, body);
  const g: ToolGroup = { el, body, head, count: 0, userToggled: false };
  head.addEventListener('click', () => {
    g.userToggled = true;
    el.classList.toggle('collapsed');
    head.setAttribute('aria-expanded', String(!el.classList.contains('collapsed')));
  });
  appendEl(el);
  return g;
}

function updateGroupHead(g: ToolGroup): void {
  g.el.classList.toggle('single', g.count < 2);
  g.head.innerHTML = `<span class="chev">▾</span> ${g.count} ta amal`;
}

function toolIcon(status: ToolState['status']): string {
  if (status === 'running') return '<span class="spinner" aria-label="Bajarilmoqda"></span>';
  return status === 'done' ? '<span class="ok">✓</span>' : '<span class="bad">✕</span>';
}

function renderTool(t: ToolState): void {
  const wasOpen = t.el.classList.contains('open');
  const parts: string[] = [];
  if (t.filePath) parts.push(`<div class="kv"><span class="muted">Fayl</span> <code class="file" data-path="${esc(t.filePath)}">${esc(t.filePath)}</code></div>`);
  if (t.input && Object.keys(t.input).length > 0) {
    parts.push(`<details><summary>Kirish</summary><pre><code>${esc(JSON.stringify(t.input, null, 2))}</code></pre></details>`);
  }
  if (t.output) parts.push(`<div class="kv"><span class="muted">Natija</span> ${esc(t.output)}</div>`);
  if (t.diff) parts.push(diffHtml(t.diff));
  if (t.status === 'done' && EDIT_TOOL_NAMES.has(t.name)) {
    parts.push(`<div class="kv"><button class="link-btn" data-tool-diff="${esc(t.id)}">Editor’da diffni ochish</button></div>`);
  }
  const expandable = parts.length > 0;
  t.el.className = `tool ${t.status}${expandable ? ' expandable' : ''}${wasOpen || (t.diff && t.status === 'done') ? ' open' : ''}`;
  t.el.innerHTML = `<button class="tool-head" ${expandable ? '' : 'tabindex="-1"'}>${toolIcon(t.status)} <b>${esc(t.name)}</b> <span class="tool-sum">${esc(t.summary)}</span>${
    expandable ? '<span class="chev">▾</span>' : ''
  }</button>${expandable ? `<div class="tool-body">${parts.join('')}</div>` : ''}`;
}

function diffHtml(diff: DiffPreview): string {
  const lines = diff.hunks
    .join('\n')
    .split('\n')
    .map((l) => {
      const cls = l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : 'ctx';
      return `<div class="${cls}">${esc(l) || ' '}</div>`;
    })
    .join('');
  return `<div class="diff-box"><div class="diff-head"><code class="file" data-path="${esc(diff.filePath)}">${esc(diff.filePath)}</code> <span class="add-n">+${diff.addedLines}</span> <span class="del-n">-${diff.removedLines}</span></div><div class="diff">${lines}</div></div>`;
}

function startTool(id: string, name: string, summary: string, filePath?: string): void {
  if (name === 'TodoWrite') return; // alohida karta
  if (!currentGroup) currentGroup = newGroup();
  const el = document.createElement('div');
  const t: ToolState = { id, el, name, summary, filePath, status: 'running', input: earlyInputs.get(id) };
  earlyInputs.delete(id);
  tools.set(id, t);
  currentGroup.count++;
  updateGroupHead(currentGroup);
  currentGroup.body.appendChild(el);
  renderTool(t);
  scrollDown();
}

function renderTodos(input: Record<string, unknown>): void {
  const todos = Array.isArray(input['todos']) ? (input['todos'] as Array<{ content?: string; status?: string }>) : [];
  if (todos.length === 0) return;
  if (!todoEl) {
    todoEl = document.createElement('div');
    todoEl.className = 'todos';
    currentGroup = null;
    appendEl(todoEl);
  }
  const done = todos.filter((x) => x.status === 'completed').length;
  todoEl.innerHTML = `<div class="todos-head">Vazifalar <span class="muted">${done}/${todos.length}</span></div>${todos
    .map((x) => {
      const st = x.status === 'completed' ? 'done' : x.status === 'in_progress' ? 'active' : 'todo';
      const mark = st === 'done' ? '✓' : st === 'active' ? '●' : '○';
      return `<div class="todo ${st}"><span class="mark">${mark}</span> ${esc(x.content ?? '')}</div>`;
    })
    .join('')}`;
  scrollDown();
}

// ---------- ruxsat ----------
const TOOL_LABEL: Record<string, string> = { Edit: 'fayl tahrirlari', Bash: 'terminal buyruqlari', PowerShell: 'PowerShell buyruqlari' };

function showPermission(req: SerializablePermission): void {
  currentGroup = null;
  const warn = req.highRiskCommand
    ? `<div class="warn">⚠ Xavfli buyruq: ${esc(req.highRiskReason ?? '')} — har safar so‘raladi</div>`
    : req.outsideRoot
      ? `<div class="warn">⚠ Loyiha papkasidan tashqarida${req.suggestedDirectory ? ' — papkani qo‘shsangiz, keyin so‘ralmaydi' : ''}</div>`
      : '';
  const btns: Array<{ a: string; label: string; cls?: string }> = [{ a: 'once', label: 'Ruxsat' }];
  if (req.canAllowAll) {
    btns.push({ a: 'session-all', label: '⚡ Shu suhbatda hammasiga ruxsat', cls: 'secondary' });
  }
  if (req.outsideRoot && req.suggestedDirectory) {
    btns.push({ a: 'add-dir', label: `📁 Papkani qo‘shish: <code>${esc(req.suggestedDirectory)}</code>`, cls: 'secondary' });
  }
  if (req.canAlwaysAllow) {
    if (req.suggestedRule && req.suggestedRule !== req.wholeToolRule) {
      btns.push({ a: 'session-rule', label: `Shu suhbatda: <code>${esc(req.suggestedRule)}</code>`, cls: 'secondary' });
    }
    if (req.wholeToolRule) {
      const what = TOOL_LABEL[req.wholeToolRule] ?? req.wholeToolRule;
      btns.push({ a: 'session-tool', label: `Shu suhbatda barcha ${esc(what)}`, cls: 'secondary' });
    }
    btns.push({ a: 'save', label: 'Qoida qilib saqlash…', cls: 'secondary' });
  }
  btns.push({ a: 'deny', label: 'Rad etish', cls: 'secondary' });

  const el = document.createElement('div');
  el.className = 'card permission';
  el.innerHTML = `<div class="card-title">HB AI ruxsat so‘ramoqda: <b>${esc(req.toolName)}</b></div>
     <div class="perm-sum">${esc(req.summary)}</div>${warn}
     <details><summary>Tafsilot</summary><pre><code>${esc(req.inputPreview)}</code></pre></details>
     ${req.diffAvailable ? '<div class="kv"><button class="link-btn" data-a="diff">Diffni editor’da ko‘rish (✓/✕ u yerda ham bor)</button></div>' : ''}
     <div class="actions perm-actions">${btns
       .map((b, i) => `<button data-a="${b.a}" class="${b.cls ?? ''}">${b.label} <kbd>${i + 1}</kbd></button>`)
       .join('')}</div>
     <div class="muted small perm-hint"><kbd>Enter</kbd> tanlanganni tasdiqlash · <kbd>↑</kbd><kbd>↓</kbd> tanlash · <kbd>Esc</kbd> rad etish</div>
     <div class="perm-save" hidden>
       <input class="rule-input" type="text" value="${esc(req.suggestedRule ?? req.wholeToolRule ?? req.toolName)}" aria-label="Qoida" spellcheck="false">
       <select class="rule-scope" aria-label="Qayerga saqlash">
         <option value="project">Shu loyiha uchun</option>
         <option value="user">Barcha loyihalar uchun</option>
       </select>
       <button data-a="save-confirm">Saqlash va ruxsat</button>
       <div class="muted rule-help">Masalan: <code>Bash(npm test:*)</code>, <code>Edit(src/**)</code>, <code>WebFetch(domain:github.com)</code></div>
     </div>`;
  appendEl(el);
  const entry: PendingPerm = { el, id: req.id, req };
  pendingPerms.set(req.id, entry);
  if (!pendingPermEl) {
    pendingPermEl = entry;
    selectPermission(0);
  } else {
    el.classList.add('queued');
  }
  updateThinking();
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
    if (b) resolvePermission(b.dataset['a'] ?? 'deny', entry);
  });
  el.querySelector<HTMLInputElement>('.rule-input')?.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') resolvePermission('save-confirm', entry);
  });
  scrollDown(true);
}

function markPermission(el: HTMLElement, allowed: boolean, note = ''): void {
  el.querySelector('.perm-actions')!.innerHTML = `<span class="muted">${allowed ? '✓ Ruxsat berildi' : '✕ Rad etildi'}${note ? ` · ${note}` : ''}</span>`;
  el.querySelector('.perm-save')?.remove();
  el.querySelector('[data-a="diff"]')?.parentElement?.remove();
  el.classList.add('resolved');
}

/** Karta hal qilindi: ro'yxatdan chiqariladi, klaviatura navbatdagi kartaga o'tadi. */
function finishPermission(entry: PendingPerm): void {
  pendingPerms.delete(entry.id);
  entry.el.classList.remove('queued');
  if (pendingPermEl === entry) {
    pendingPermEl = pendingPerms.values().next().value ?? null;
    if (pendingPermEl) {
      pendingPermEl.el.classList.remove('queued');
      selectPermission(0);
      pendingPermEl.el.scrollIntoView({ block: 'nearest' });
    }
  }
}

function resolvePermission(action: string, target: PendingPerm | null = pendingPermEl): void {
  if (!target || !pendingPerms.has(target.id)) return;
  const { el, id, req } = target;
  if (action === 'diff') {
    vscode.postMessage({ type: 'openDiff', id });
    return;
  }
  if (action === 'save') {
    const box = el.querySelector<HTMLElement>('.perm-save');
    if (box) {
      box.hidden = !box.hidden;
      if (!box.hidden) box.querySelector<HTMLInputElement>('.rule-input')?.select();
    }
    return;
  }
  finishPermission(target);
  if (action === 'deny') {
    vscode.postMessage({ type: 'permission', id, behavior: 'deny' });
    markPermission(el, false);
  } else if (action === 'save-confirm') {
    const rule = el.querySelector<HTMLInputElement>('.rule-input')?.value.trim() ?? '';
    const scope = (el.querySelector<HTMLSelectElement>('.rule-scope')?.value ?? 'project') as 'project' | 'user';
    vscode.postMessage({ type: 'permission', id, behavior: 'allow', rule, persist: scope });
    markPermission(el, true, `qoida saqlandi: ${esc(rule)} (${scope === 'project' ? 'loyiha' : 'global'})`);
  } else if (action === 'session-rule') {
    vscode.postMessage({ type: 'permission', id, behavior: 'allow', scope: 'session-rule', rule: req.suggestedRule });
    markPermission(el, true, `shu suhbatda: ${esc(req.suggestedRule ?? '')}`);
  } else if (action === 'session-all') {
    vscode.postMessage({ type: 'permission', id, behavior: 'allow', scope: 'session-all' });
    markPermission(el, true, 'shu suhbatda hammasiga ruxsat');
  } else if (action === 'add-dir') {
    vscode.postMessage({ type: 'permission', id, behavior: 'allow', addDir: req.suggestedDirectory });
    markPermission(el, true, `papka qo‘shildi: ${esc(req.suggestedDirectory ?? '')}`);
  } else if (action === 'session-tool') {
    vscode.postMessage({ type: 'permission', id, behavior: 'allow', scope: 'session-tool' });
    markPermission(el, true, `shu suhbatda barcha ${esc(req.wholeToolRule ?? req.toolName)}`);
  } else {
    vscode.postMessage({ type: 'permission', id, behavior: 'allow', scope: 'once' });
    markPermission(el, true);
  }
  updateThinking();
}

/** Klaviatura: 1..N — kartadagi tugmalar tartibida. */
function permButtons(): HTMLElement[] {
  return pendingPermEl ? Array.from(pendingPermEl.el.querySelectorAll<HTMLElement>('.perm-actions [data-a]')) : [];
}

/** Tanlangan tugmani belgilaydi va fokuslaydi (Enter shu tugmani bosadi). */
function selectPermission(i: number): void {
  const btns = permButtons();
  if (btns.length === 0) return;
  const idx = ((i % btns.length) + btns.length) % btns.length;
  btns.forEach((b, j) => b.classList.toggle('selected', j === idx));
  btns[idx]!.focus({ preventScroll: true });
}

function selectedPermIndex(): number {
  return Math.max(
    permButtons().findIndex((b) => b.classList.contains('selected')),
    0,
  );
}

/** Enter / ↑↓ / Esc — ruxsat kartasi uchun. true = hodisa ishlatildi. */
function permissionKey(e: KeyboardEvent): boolean {
  if (!pendingPermEl) return false;
  const btns = permButtons();
  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
    selectPermission(selectedPermIndex() + 1);
    return true;
  }
  if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
    selectPermission(selectedPermIndex() - 1);
    return true;
  }
  if (e.key === 'Escape') {
    resolvePermission('deny');
    return true;
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    // Fokus kartadagi boshqa tugmada bo'lsa (masalan "Diffni ko'rish") — o'sha bosiladi.
    const t = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>('[data-a]') : null;
    const target = t && pendingPermEl.el.contains(t) ? t : btns[selectedPermIndex()];
    if (target) resolvePermission(target.dataset['a'] ?? 'once');
    return true;
  }
  return false;
}

function permissionByKey(n: number): boolean {
  if (!pendingPermEl) return false;
  const b = pendingPermEl.el.querySelectorAll<HTMLElement>('.perm-actions [data-a]')[n - 1];
  if (!b) return false;
  resolvePermission(b.dataset['a'] ?? 'deny');
  return true;
}

// ---------- holat o'zgarishi ----------
function setBusy(b: boolean): void {
  busy = b;
  sendBtn.hidden = b;
  stopBtn.hidden = !b;
  inputEl.disabled = b;
  if (!b) {
    endThinking();
    endStreaming();
    for (const p of pendingPerms.values()) markPermission(p.el, false, 'to‘xtatildi');
    pendingPerms.clear();
    pendingPermEl = null;
    for (const g of Array.from(messagesEl.querySelectorAll<HTMLElement>('.tool-group'))) {
      // 3+ amal bo'lsa tugagach avtomatik yig'iladi (foydalanuvchi o'zi ochgan bo'lsa tegmaymiz)
      const count = g.querySelectorAll('.tool').length;
      if (count >= 3 && !g.classList.contains('user-open')) g.classList.add('collapsed');
    }
    currentGroup = null;
    inputEl.focus();
  }
  updateThinking();
}

function resetView(): void {
  messagesEl.innerHTML = '';
  tools.clear();
  earlyInputs.clear();
  endStreaming();
  thinkingBlock = null;
  thinkingEl = null;
  currentGroup = null;
  todoEl = null;
  pendingPerms.clear();
  pendingPermEl = null;
  usageEl.textContent = '';
  titleEl.textContent = DEFAULT_TITLE;
  hasMessages = false;
  stick = true;
  closeHistory();
  syncEmpty();
}

function loadMessages(list: ChatMessage[]): void {
  for (const m of list) addBubble(m.role, m.content, { id: m.id, context: m.context });
  hasMessages = list.length > 0;
  scrollDown(true);
}

function send(): void {
  const text = inputEl.value.trim();
  if (!text || busy) return;
  inputEl.value = '';
  autoGrow();
  closeMenu();
  const images = pendingImages;
  pendingImages = [];
  renderAttachments();
  vscode.postMessage({ type: 'send', text, images, includeContext });
}

// ---------- menyu (model / rejim / slash / @) ----------
interface MenuItem {
  id: string;
  label: string;
  desc?: string;
  checked?: boolean;
  /** Bo'lim sarlavhasi (tanlab bo'lmaydi). */
  header?: boolean;
  disabled?: boolean;
}
let menu: { kind: 'model' | 'mode' | 'slash' | 'mention'; items: MenuItem[]; index: number; onPick: (i: MenuItem) => void } | null = null;

function renderMenu(): void {
  if (!menu) {
    menuEl.hidden = true;
    menuEl.innerHTML = '';
    return;
  }
  menuEl.hidden = false;
  menuEl.innerHTML = menu.items
    .map((it, i) =>
      it.header
        ? `<div class="menu-head">${esc(it.label)}</div>`
        : `<div class="menu-item${i === menu!.index ? ' active' : ''}${it.disabled ? ' disabled' : ''}" role="option" data-i="${i}"><span class="mi-check">${it.checked ? '✓' : ''}</span><span class="mi-label">${esc(it.label)}</span>${
            it.desc ? `<span class="mi-desc muted">${esc(it.desc)}</span>` : ''
          }</div>`,
    )
    .join('');
  menuEl.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
}

function showMenu(kind: NonNullable<typeof menu>['kind'], items: MenuItem[], onPick: (i: MenuItem) => void): void {
  if (items.length === 0) {
    closeMenu();
    return;
  }
  const checked = items.findIndex((x) => x.checked && !x.header);
  menu = { kind, items, index: kind === 'slash' || kind === 'mention' ? 0 : Math.max(checked, 0), onPick };
  renderMenu();
}

function closeMenu(): void {
  menu = null;
  renderMenu();
}

function pickMenu(i: number): void {
  const m = menu;
  const item = m?.items[i];
  if (!m || !item) return;
  closeMenu();
  m.onPick(item);
}

menuEl.addEventListener('mousedown', (e) => {
  e.preventDefault(); // textarea fokusini saqlaydi
  const t = (e.target as HTMLElement).closest<HTMLElement>('.menu-item');
  if (t && !t.classList.contains('disabled')) pickMenu(Number(t.dataset['i']));
});

function openModelMenu(): void {
  if (menu?.kind === 'model') return closeMenu();
  const cur = currentModelOption();
  const st = modelState;
  const items: MenuItem[] = [{ id: 'h:model', label: 'Model', header: true }];
  for (const m of models) {
    items.push({ id: `model:${m.id}`, label: shortModel(m.id), desc: m.description, checked: m.id === cur?.id });
  }
  const efforts = cur?.efforts;
  if (!efforts || efforts.length > 0) {
    items.push({ id: 'h:effort', label: 'Effort — fikrlash chuqurligi', header: true });
    for (const e of ['auto', ...(efforts ?? ['low', 'medium', 'high', 'xhigh', 'max'])] as EffortChoice[]) {
      items.push({ id: `effort:${e}`, label: e === 'auto' ? 'auto' : e, desc: EFFORT_INFO[e], checked: (st?.effort ?? 'auto') === e });
    }
  }
  items.push({ id: 'h:opts', label: 'Qo‘shimcha', header: true });
  items.push({
    id: 'thinking',
    label: '💭 Fikrlashni ko‘rsatish',
    desc: 'Model o‘ylash jarayonining qisqacha xulosasi',
    checked: st?.showThinking ?? true,
  });
  if (cur?.fastMode) {
    items.push({ id: 'fast', label: '⚡ Fast mode', desc: 'Tezroq javob, narxi ~2 barobar', checked: st?.fastMode ?? false });
  }
  showMenu('model', items, (it) => {
    const [kind, val = ''] = it.id.split(/:(.*)/s);
    if (kind === 'model') vscode.postMessage({ type: 'setModel', model: val });
    else if (kind === 'effort') vscode.postMessage({ type: 'setEffort', effort: val as EffortChoice });
    else if (kind === 'thinking') vscode.postMessage({ type: 'setShowThinking', value: !(st?.showThinking ?? true) });
    else if (kind === 'fast') vscode.postMessage({ type: 'setFastMode', value: !(st?.fastMode ?? false) });
  });
}

function openModeMenu(): void {
  if (menu?.kind === 'mode') return closeMenu();
  showMenu(
    'mode',
    MODE_ORDER.map((m) => ({ id: m, label: MODE_LABELS[m].label, desc: MODE_LABELS[m].desc, checked: m === currentMode })),
    (it) => vscode.postMessage({ type: 'setMode', mode: it.id as PermissionModeId }),
  );
}

function cycleMode(): void {
  const next = MODE_ORDER[(MODE_ORDER.indexOf(currentMode) + 1) % MODE_ORDER.length] ?? 'default';
  vscode.postMessage({ type: 'setMode', mode: next });
}

function runCommand(id: string): void {
  switch (id) {
    case 'new':
    case 'clear':
      vscode.postMessage({ type: 'newChat' });
      break;
    case 'history':
      openHistory();
      break;
    case 'model':
      openModelMenu();
      break;
    case 'mode':
      openModeMenu();
      break;
    case 'permissions':
      openPermissions();
      break;
    case 'attach':
      vscode.postMessage({ type: 'pickAttachments' });
      break;
    case 'update':
      hostCommand('checkUpdates');
      break;
    case 'versions':
      hostCommand('installVersion');
      break;
    case 'settings':
      hostCommand('onboarding');
      break;
    case 'schedule':
      hostCommand('schedules');
      break;
    case 'help':
      addSystem(
        [
          '**HB AI buyruqlari**',
          ...COMMANDS.map((c) => `- \`${c.label}\` — ${c.desc}`),
          '',
          '- `@fayl` — faylni eslatib o‘tish · `Ctrl/Cmd+Alt+K` — belgilangan kodni qo‘shish',
          '- Rasm: joylashtiring (Ctrl+V), sudrab tashlang yoki 📎 tugmasi',
          '- Xabardagi `↶` — shu joyga qaytarish (fayllar va/yoki suhbat)',
          '- `⋯` menyusi — yangilash, versiyalar, ma’lumotlarni tozalash, o‘chirish',
          '- `Shift+Tab` — ruxsat rejimini almashtirish',
          '- `Esc` — to‘xtatish',
          '- Ruxsat kartasida: `Enter` — tasdiqlash, `↑`/`↓` — tanlash, `1`–`5` — raqam bilan, `Esc` — rad etish',
        ].join('\n'),
      );
      break;
  }
}

// @ eslatma
let mentionQuery: string | null = null;
let mentionTimer: number | undefined;

function updateAutocomplete(): void {
  const before = inputEl.value.slice(0, inputEl.selectionStart);
  if (/^\/\S*$/.test(before)) {
    mentionQuery = null;
    const q = before.slice(1).toLowerCase();
    showMenu(
      'slash',
      COMMANDS.filter((c) => c.id.startsWith(q)).map((c) => ({ id: c.id, label: c.label, desc: c.desc })),
      (it) => {
        inputEl.value = '';
        autoGrow();
        runCommand(it.id);
      },
    );
    return;
  }
  const m = /(?:^|\s)@([^\s@]*)$/.exec(before);
  if (m) {
    mentionQuery = m[1] ?? '';
    window.clearTimeout(mentionTimer);
    mentionTimer = window.setTimeout(() => vscode.postMessage({ type: 'searchFiles', query: mentionQuery ?? '' }), 120);
    return;
  }
  mentionQuery = null;
  if (menu && (menu.kind === 'slash' || menu.kind === 'mention')) closeMenu();
}

function showMentionResults(query: string, files: string[]): void {
  if (mentionQuery === null || query !== mentionQuery) return;
  showMenu(
    'mention',
    files.map((f) => ({ id: f, label: f })),
    (it) => {
      const caret = inputEl.selectionStart;
      const before = inputEl.value.slice(0, caret).replace(/@([^\s@]*)$/, `@${it.id} `);
      inputEl.value = before + inputEl.value.slice(caret);
      inputEl.setSelectionRange(before.length, before.length);
      autoGrow();
      inputEl.focus();
    },
  );
}

// ---------- tarix paneli ----------
function openHistory(): void {
  awaitingList = true;
  vscode.postMessage({ type: 'listSessions' });
}

type PanelName = 'history' | 'perm' | 'onboarding';

function currentPanel(): PanelName | undefined {
  return appEl.dataset['panel'] as PanelName | undefined;
}

function openPanel(name: PanelName): void {
  closeMenu();
  appEl.classList.add('show-panel');
  appEl.dataset['panel'] = name;
  historyPanel.hidden = name !== 'history';
  permPanel.hidden = name !== 'perm';
  onboardingEl.hidden = name !== 'onboarding';
  emptyEl.hidden = true;
}

function closePanels(): void {
  appEl.classList.remove('show-panel');
  delete appEl.dataset['panel'];
  historyPanel.hidden = true;
  permPanel.hidden = true;
  onboardingEl.hidden = true;
  syncEmpty();
}

function closeHistory(): void {
  if (currentPanel() === 'history') closePanels();
}

function dayLabel(ts: number): string {
  const d = new Date(ts);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dayMs = 86_400_000;
  if (ts >= today.getTime()) return 'Bugun';
  if (ts >= today.getTime() - dayMs) return 'Kecha';
  if (ts >= today.getTime() - 7 * dayMs) return 'Oxirgi 7 kun';
  return d.toLocaleDateString('uz-UZ', { year: 'numeric', month: 'long' });
}

function renderHistory(): void {
  const q = historySearch.value.trim().toLowerCase();
  const list = sessions.filter((s) => !q || s.title.toLowerCase().includes(q));
  if (list.length === 0) {
    historyList.innerHTML = `<div class="muted history-empty">${sessions.length ? 'Hech narsa topilmadi' : 'Hali suhbatlar yo‘q'}</div>`;
    return;
  }
  let lastGroup = '';
  historyList.innerHTML = list
    .map((s) => {
      const g = dayLabel(s.updatedAt);
      const head = g !== lastGroup ? `<div class="history-group">${esc(g)}</div>` : '';
      lastGroup = g;
      const time = new Date(s.updatedAt).toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' });
      return `${head}<div class="history-item${s.id === activeSessionId ? ' active' : ''}" data-id="${esc(s.id)}" tabindex="0">
        <div class="hi-main"><div class="hi-title">${esc(s.title)}</div><div class="hi-meta muted">${time} · ${s.messageCount} xabar</div></div>
        <div class="hi-actions"><button class="icon" data-act="rename" title="Qayta nomlash" aria-label="Qayta nomlash">✎</button><button class="icon" data-act="delete" title="O‘chirish" aria-label="O‘chirish">🗑</button></div>
      </div>`;
    })
    .join('');
}

function startRename(titleNode: HTMLElement, id: string, current: string): void {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'rename-input';
  input.value = current;
  titleNode.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (commit: boolean): void => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (commit && v && v !== current) vscode.postMessage({ type: 'renameSession', id, title: v });
    else vscode.postMessage({ type: 'listSessions' });
    if (titleNode === titleEl) input.replaceWith(titleEl);
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (e) => e.stopPropagation());
}

historyList.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  const item = target.closest<HTMLElement>('.history-item');
  if (!item) return;
  const id = item.dataset['id'] ?? '';
  const act = target.closest<HTMLElement>('[data-act]')?.dataset['act'];
  if (act === 'rename') {
    const t = item.querySelector<HTMLElement>('.hi-title')!;
    startRename(t, id, t.textContent ?? '');
  } else if (act === 'delete') {
    const btn = target.closest<HTMLButtonElement>('[data-act]')!;
    if (btn.dataset['confirm']) {
      vscode.postMessage({ type: 'deleteSession', id });
    } else {
      btn.dataset['confirm'] = '1';
      btn.textContent = 'Aniq?';
      btn.classList.add('danger');
      window.setTimeout(() => {
        btn.textContent = '🗑';
        btn.classList.remove('danger');
        delete btn.dataset['confirm'];
      }, 3000);
    }
  } else {
    vscode.postMessage({ type: 'openSession', id });
  }
});
historyList.addEventListener('keydown', (e) => {
  const item = (e.target as HTMLElement).closest<HTMLElement>('.history-item');
  if (item && e.key === 'Enter' && e.target === item) vscode.postMessage({ type: 'openSession', id: item.dataset['id'] ?? '' });
});
historySearch.addEventListener('input', renderHistory);
historyClose.addEventListener('click', closeHistory);

// ---------- hodisalar ----------
sendBtn.addEventListener('click', send);
stopBtn.addEventListener('click', () => vscode.postMessage({ type: 'stop' }));
newBtn.addEventListener('click', () => vscode.postMessage({ type: 'newChat' }));
historyBtn.addEventListener('click', () => (currentPanel() === 'history' ? closePanels() : openHistory()));
modelBtn.addEventListener('click', openModelMenu);
modeBtn.addEventListener('click', openModeMenu);
toBottomBtn.addEventListener('click', () => scrollDown(true));
titleEl.addEventListener('dblclick', () => {
  if (hasMessages && !busy) startRename(titleEl, '', titleEl.textContent ?? '');
});

messagesEl.addEventListener('scroll', () => {
  stick = isNearBottom();
  toBottomBtn.hidden = stick;
});

// event delegation: havola, fayl yo'li, nusxa olish, tool ochish
messagesEl.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const link = t.closest<HTMLElement>('a[data-url]');
  if (link) {
    e.preventDefault();
    vscode.postMessage({ type: 'openLink', url: link.dataset['url'] ?? '' });
    return;
  }
  const file = t.closest<HTMLElement>('[data-path]');
  if (file) {
    vscode.postMessage({ type: 'openFile', path: file.dataset['path'] ?? '' });
    return;
  }
  const copyCode = t.closest<HTMLElement>('[data-copy]');
  if (copyCode) {
    const code = copyCode.closest('.codeblock')?.querySelector('code')?.textContent ?? '';
    vscode.postMessage({ type: 'copy', text: code });
    copyCode.textContent = 'Nusxalandi ✓';
    window.setTimeout(() => (copyCode.textContent = 'Nusxa'), 1500);
    return;
  }
  const copyMsg = t.closest<HTMLElement>('[data-msg-copy]');
  if (copyMsg) {
    const root = copyMsg.closest<HTMLElement>('.msg');
    vscode.postMessage({ type: 'copy', text: (root && rawText.get(root)) ?? '' });
    copyMsg.textContent = '✓';
    window.setTimeout(() => (copyMsg.textContent = '⧉'), 1500);
    return;
  }
  const rw = t.closest<HTMLElement>('[data-rewind]');
  if (rw) {
    if (!busy) vscode.postMessage({ type: 'rewind', messageId: rw.dataset['rewind'] ?? '' });
    else addSystem('Avval joriy javobni to‘xtating (Esc).');
    return;
  }
  const td = t.closest<HTMLElement>('[data-tool-diff]');
  if (td) {
    vscode.postMessage({ type: 'openToolDiff', toolUseId: td.dataset['toolDiff'] ?? '' });
    return;
  }
  const head = t.closest<HTMLElement>('.tool-head');
  if (head) head.parentElement?.classList.toggle('open');
  const gh = t.closest<HTMLElement>('.group-head');
  if (gh) gh.parentElement?.classList.add('user-open');
});

document.querySelectorAll<HTMLButtonElement>('.suggestion').forEach((b) =>
  b.addEventListener('click', () => {
    inputEl.value = b.dataset['text'] ?? '';
    autoGrow();
    inputEl.focus();
  }),
);

inputEl.addEventListener('input', () => {
  autoGrow();
  updateAutocomplete();
});
inputEl.addEventListener('keydown', (e) => {
  if (menu && (menu.kind === 'slash' || menu.kind === 'mention') && !e.isComposing) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = menu.items.length;
      menu.index = (menu.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      renderMenu();
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      pickMenu(menu.index);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      closeMenu();
      return;
    }
  }
  if (e.key === 'Tab' && e.shiftKey) {
    e.preventDefault();
    cycleMode();
    return;
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    send();
  }
});

window.addEventListener('keydown', (e) => {
  const inField = e.target instanceof Element && e.target.closest('textarea, input, select') !== null;
  if (pendingPermEl && !inField && !menu && permissionKey(e)) {
    e.preventDefault();
    return;
  }
  if (e.key === 'Escape') {
    if (menu) closeMenu();
    else if (currentPanel() && currentPanel() !== 'onboarding') closePanels();
    else if (busy) vscode.postMessage({ type: 'stop' });
    return;
  }
  if (pendingPermEl && !inField && /^[1-9]$/.test(e.key)) {
    if (permissionByKey(Number(e.key))) e.preventDefault();
  }
});
document.addEventListener('mousedown', (e) => {
  if (menu && (menu.kind === 'model' || menu.kind === 'mode') && !(e.target as HTMLElement).closest('#menu, #model, #mode')) closeMenu();
});

// ---------- ruxsatlar paneli ----------
const AUTO_ITEMS: Array<{ key: keyof AutoApprove; label: string; desc: string }> = [
  { key: 'edits', label: 'Fayl tahrirlari', desc: 'Loyiha ichidagi Edit/Write so‘ramasdan bajariladi (checkpoint bilan qaytarish mumkin)' },
  { key: 'commands', label: 'Terminal buyruqlari', desc: 'Bash/PowerShell so‘ramasdan (xavfli buyruqlar baribir so‘raladi)' },
  { key: 'web', label: 'Veb', desc: 'WebFetch / WebSearch' },
  { key: 'mcp', label: 'MCP tool‘lari', desc: 'mcp__* tool‘lari' },
];
const SCOPE_INFO: Record<RuleScope, { title: string; desc: string }> = {
  session: { title: 'Shu suhbat', desc: 'Yangi suhbatda o‘chadi' },
  project: { title: 'Shu loyiha', desc: 'Faqat sizning kompyuteringizda, repoga tushmaydi' },
  user: { title: 'Barcha loyihalar', desc: 'Sozlamalar: hbAi.permissions.*' },
};
const KIND_LABEL: Record<RuleKind, string> = { allow: 'ruxsat', ask: 'so‘rash', deny: 'taqiq' };

function rulesHtml(scope: RuleScope, set: RuleSet): string {
  const rows = (['allow', 'ask', 'deny'] as RuleKind[]).flatMap((k) =>
    set[k].map(
      (r) =>
        `<div class="rule-row"><span class="rule-kind ${k}">${KIND_LABEL[k]}</span><code class="rule-text">${esc(r)}</code><button class="icon" data-remove-rule="${esc(r)}" data-kind="${k}" data-scope="${scope}" title="O‘chirish" aria-label="O‘chirish">✕</button></div>`,
    ),
  );
  return `<div class="rule-group"><div class="rule-group-head"><b>${SCOPE_INFO[scope].title}</b> <span class="muted">${SCOPE_INFO[scope].desc}</span></div>${
    rows.length ? rows.join('') : '<div class="muted rule-empty">Qoida yo‘q</div>'
  }</div>`;
}

function renderPermissions(): void {
  if (!permState) return;
  const st = permState;
  permBody.innerHTML = `
    <div class="perm-section">
      <div class="perm-section-title">Tez sozlash</div>
      <label class="toggle"><input type="checkbox" id="perm-session-all" ${st.sessionAllowAll ? 'checked' : ''}><span><b>⚡ Shu suhbatda hammasiga ruxsat</b><br><span class="muted">Yangi suhbatda o‘chadi</span></span></label>
      <label class="toggle"><input type="checkbox" id="perm-mode-all" ${st.allowAllMode ? 'checked' : ''}><span><b>Doim hammasiga ruxsat</b> (rejim)<br><span class="muted">Barcha suhbatlarda so‘ramaydi. <code>Shift+Tab</code> bilan ham almashadi</span></span></label>
      <div class="muted small">Ikkalasida ham xavfli buyruqlar (<code>rm -rf</code>, <code>git push --force</code>…), <b>taqiq</b>/<b>so‘rash</b> qoidalari va loyihadan tashqariga yozish so‘raladi.</div>
    </div>
    <div class="perm-section">
      <div class="perm-section-title">Qo‘shimcha papkalar</div>
      <div class="muted small">Bu papkalar loyiha ichidagidek ishlaydi (masalan git worktree’lar).</div>
      ${[...st.projectDirectories.map((d) => ({ d, sc: 'project' })), ...st.userDirectories.map((d) => ({ d, sc: 'user' }))]
        .map(
          ({ d, sc }) =>
            `<div class="rule-row"><span class="rule-kind allow">${sc === 'project' ? 'loyiha' : 'global'}</span><code class="rule-text">${esc(d)}</code><button class="icon" data-remove-dir="${esc(d)}" data-scope="${sc}" title="O‘chirish" aria-label="O‘chirish">✕</button></div>`,
        )
        .join('') || '<div class="muted rule-empty">Papka yo‘q</div>'}
      <div class="rule-add">
        <input id="dir-text" type="text" placeholder="A:\\work\\.wt" spellcheck="false" aria-label="Papka yo‘li">
        <select id="dir-scope" aria-label="Qayerga"><option value="project">loyiha</option><option value="user">global</option></select>
        <button id="dir-add-btn">Qo‘shish</button>
        <button id="dir-pick-btn" class="secondary">Tanlash…</button>
      </div>
    </div>
    <div class="perm-section">
      <div class="perm-section-title">Avtomatik ruxsat</div>
      ${AUTO_ITEMS.map(
        (it) =>
          `<label class="toggle"><input type="checkbox" data-auto="${it.key}" ${st.autoApprove[it.key] ? 'checked' : ''}><span><b>${it.label}</b><br><span class="muted">${it.desc}</span></span></label>`,
      ).join('')}
      <div class="muted small">O‘qish (Read/Glob/Grep) loyiha ichida doim ruxsat. Loyihadan tashqari va xavfli amallar har doim so‘raladi.</div>
    </div>
    <div class="perm-section">
      <div class="perm-section-title">Qoidalar</div>
      ${rulesHtml('session', st.session)}${rulesHtml('project', st.project)}${rulesHtml('user', st.user)}
      <div class="rule-add">
        <select id="rule-kind" aria-label="Turi"><option value="allow">ruxsat</option><option value="ask">so‘rash</option><option value="deny">taqiq</option></select>
        <input id="rule-text" type="text" placeholder="Bash(npm test:*)" spellcheck="false" aria-label="Qoida">
        <select id="rule-scope" aria-label="Qayerga"><option value="project">loyiha</option><option value="user">global</option><option value="session">suhbat</option></select>
        <button id="rule-add-btn">Qo‘shish</button>
      </div>
      ${st.error ? `<div class="warn">${esc(st.error)}</div>` : ''}
      <details class="rule-help-box"><summary>Qoida yozish qo‘llanmasi</summary>
        <ul>
          <li><code>Bash</code> — barcha buyruqlar · <code>Bash(npm test)</code> — aynan shu · <code>Bash(npm run test:*)</code> — shu bilan boshlanadigan</li>
          <li><code>Edit</code> — barcha tahrirlar · <code>Edit(src/**)</code> — src ichida · <code>Read(//etc/**)</code> — absolyut yo‘l</li>
          <li><code>WebFetch(domain:github.com)</code> · <code>mcp__server__*</code></li>
          <li>Tartib: <b>taqiq</b> &gt; <b>so‘rash</b> &gt; <b>ruxsat</b>. <code>a &amp;&amp; b</code> kabi buyruqlarda har bir qism ruxsatli bo‘lishi kerak.</li>
        </ul>
      </details>
    </div>`;
}

function openPermissions(): void {
  vscode.postMessage({ type: 'getPermissions', open: true });
}

permBody.addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === 'perm-session-all') {
    vscode.postMessage({ type: 'setSessionAllowAll', value: t.checked });
    return;
  }
  if (t.id === 'perm-mode-all') {
    vscode.postMessage({ type: 'setMode', mode: t.checked ? 'allowAll' : 'default' });
    return;
  }
  const key = t.dataset['auto'] as keyof AutoApprove | undefined;
  if (key && permState) vscode.postMessage({ type: 'setAutoApprove', value: { ...permState.autoApprove, [key]: t.checked } });
});
permBody.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const rm = t.closest<HTMLElement>('[data-remove-rule]');
  if (rm) {
    vscode.postMessage({
      type: 'removeRule',
      scope: rm.dataset['scope'] as RuleScope,
      kind: rm.dataset['kind'] as RuleKind,
      rule: rm.dataset['removeRule'] ?? '',
    });
    return;
  }
  if (t.id === 'rule-add-btn') addRuleFromForm();
  const rd = t.closest<HTMLElement>('[data-remove-dir]');
  if (rd) {
    vscode.postMessage({ type: 'removeDirectory', scope: rd.dataset['scope'] as 'project' | 'user', dir: rd.dataset['removeDir'] ?? '' });
    return;
  }
  if (t.id === 'dir-add-btn') {
    const dir = ($('dir-text') as HTMLInputElement).value.trim();
    if (dir) vscode.postMessage({ type: 'addDirectory', scope: ($('dir-scope') as HTMLSelectElement).value as 'project' | 'user', dir });
  }
  if (t.id === 'dir-pick-btn') vscode.postMessage({ type: 'pickDirectory' });
});
permBody.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).id === 'rule-text' && e.key === 'Enter') addRuleFromForm();
});
function addRuleFromForm(): void {
  const rule = ($('rule-text') as HTMLInputElement).value.trim();
  if (!rule) return;
  vscode.postMessage({
    type: 'addRule',
    kind: ($('rule-kind') as HTMLSelectElement).value as RuleKind,
    scope: ($('rule-scope') as HTMLSelectElement).value as RuleScope,
    rule,
  });
}
permClose.addEventListener('click', closePanels);
permBtn.addEventListener('click', () => (currentPanel() === 'perm' ? closePanels() : openPermissions()));
moreBtn.addEventListener('click', () => hostCommand('menu'));

function hostCommand(command: HostCommand): void {
  vscode.postMessage({ type: 'hostCommand', command });
}

// ---------- boshlang'ich sozlash (birinchi o'rnatishda) ----------
function renderOnboarding(hasKey: boolean): void {
  onboardingEl.innerHTML = `
    <div class="ob">
      <div class="empty-logo">✻</div>
      <h1>HB AI ga xush kelibsiz</h1>
      <p class="muted">Bir daqiqada sozlab olamiz. Keyin ham <code>⋯ → Boshlang‘ich sozlash</code> yoki <code>/settings</code> orqali o‘zgartirasiz.</p>
      <div class="ob-step"><div class="ob-num">1</div><div class="ob-body"><b>Anthropic API kalit</b>
        <div class="muted">Faqat sizning kompyuteringizda (VS Code SecretStorage) saqlanadi.</div>
        <button id="ob-key" class="${hasKey ? 'secondary' : ''}">${hasKey ? '✓ Kalit kiritilgan — o‘zgartirish' : 'Kalitni kiritish'}</button></div></div>
      <div class="ob-step"><div class="ob-num">2</div><div class="ob-body"><b>Ruxsatlar qanday bo‘lsin?</b>
        <label class="ob-opt"><input type="radio" name="ob-profile" value="careful"><span><b>Ehtiyotkor</b> — har bir tahrir va buyruq uchun so‘raydi</span></label>
        <label class="ob-opt"><input type="radio" name="ob-profile" value="balanced" checked><span><b>Muvozanatli (tavsiya)</b> — loyiha ichidagi tahrirlar avtomatik, buyruqlar so‘raladi</span></label>
        <label class="ob-opt"><input type="radio" name="ob-profile" value="free"><span><b>Erkin</b> — tahrir, buyruq, veb avtomatik (xavfli buyruqlar baribir so‘raladi)</span></label>
        <div class="muted small">Har qanday holatda checkpoint orqali o‘zgarishlarni qaytarish mumkin.</div></div></div>
      <div class="ob-step"><div class="ob-num">3</div><div class="ob-body"><b>Qo‘shimcha</b>
        <label class="toggle"><input type="checkbox" id="ob-updates" checked><span>Yangi versiyalarni avtomatik tekshirish (GitHub Releases)</span></label>
        <label class="toggle"><input type="checkbox" id="ob-ctx" checked><span>Ochiq fayl va belgilangan kodni xabarga qo‘shish</span></label></div></div>
      <button id="ob-done" class="ob-done">Boshlash</button>
    </div>`;
  openPanel('onboarding');
}

onboardingEl.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  if (t.id === 'ob-key') hostCommand('setApiKey');
  if (t.id === 'ob-done') {
    const profile = (onboardingEl.querySelector<HTMLInputElement>('input[name="ob-profile"]:checked')?.value ?? 'balanced') as PermissionProfile;
    vscode.postMessage({
      type: 'onboardingDone',
      profile,
      checkUpdates: ($('ob-updates') as HTMLInputElement).checked,
      includeContext: ($('ob-ctx') as HTMLInputElement).checked,
    });
    closePanels();
  }
});

// ---------- biriktirmalar va editor konteksti ----------
const ALLOWED_IMG = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

function renderAttachments(): void {
  attachmentsEl.hidden = pendingImages.length === 0;
  attachmentsEl.innerHTML = pendingImages
    .map(
      (img, i) =>
        `<div class="att" title="${esc(img.name)}"><img src="data:${esc(img.mediaType)};base64,${img.data}" alt="${esc(img.name)}"><button class="att-x" data-att="${i}" aria-label="Olib tashlash">✕</button></div>`,
    )
    .join('');
}

function addImages(list: ImageAttachment[]): void {
  for (const img of list) {
    if (pendingImages.length >= 5) {
      addSystem('Ko‘pi bilan 5 ta rasm biriktirish mumkin.');
      break;
    }
    if (ALLOWED_IMG.includes(img.mediaType) && /^[A-Za-z0-9+/=]+$/.test(img.data)) pendingImages.push(img);
  }
  renderAttachments();
}

function readImageFile(file: File): void {
  if (!ALLOWED_IMG.includes(file.type)) return;
  if (file.size > 5 * 1024 * 1024) {
    addSystem(`**${esc(file.name)}**: rasm 5 MB dan katta.`);
    return;
  }
  const r = new FileReader();
  r.onload = () => {
    const url = String(r.result);
    const data = url.slice(url.indexOf(',') + 1);
    addImages([{ name: file.name || 'rasm.png', mediaType: file.type, data }]);
  };
  r.readAsDataURL(file);
}

attachmentsEl.addEventListener('click', (e) => {
  const x = (e.target as HTMLElement).closest<HTMLElement>('[data-att]');
  if (!x) return;
  pendingImages.splice(Number(x.dataset['att']), 1);
  renderAttachments();
});
attachBtn.addEventListener('click', () => vscode.postMessage({ type: 'pickAttachments' }));

inputEl.addEventListener('paste', (e) => {
  const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
  if (files.length === 0) return;
  e.preventDefault();
  files.forEach(readImageFile);
});
composerEl.addEventListener('dragover', (e) => {
  e.preventDefault();
  composerEl.classList.add('drop');
});
composerEl.addEventListener('dragleave', () => composerEl.classList.remove('drop'));
composerEl.addEventListener('drop', (e) => {
  e.preventDefault();
  composerEl.classList.remove('drop');
  const dt = e.dataTransfer;
  if (!dt) return;
  Array.from(dt.files)
    .filter((f) => f.type.startsWith('image/'))
    .forEach(readImageFile);
  const uriList = dt.getData('text/uri-list') || dt.getData('application/vnd.code.uri-list');
  const uris = uriList
    .split(/\r?\n/)
    .map((u) => u.trim())
    .filter((u) => u && !u.startsWith('#'));
  if (uris.length) vscode.postMessage({ type: 'dropUris', uris });
});

function renderCtx(): void {
  ctxBtn.hidden = !ctxLabel;
  ctxBtn.textContent = ctxLabel ? `📄 ${ctxLabel}` : '';
  ctxBtn.classList.toggle('off', !includeContext);
  ctxBtn.title = includeContext
    ? 'Ochiq fayl / belgilangan kod xabarga qo‘shiladi — bosib o‘chirish'
    : 'Editor konteksti o‘chirilgan — bosib yoqish';
}
ctxBtn.addEventListener('click', () => {
  includeContext = !includeContext;
  renderCtx();
  vscode.postMessage({ type: 'setIncludeContext', value: includeContext });
});

function insertAtCaret(text: string): void {
  const start = inputEl.selectionStart ?? inputEl.value.length;
  const end = inputEl.selectionEnd ?? start;
  const before = inputEl.value.slice(0, start);
  const sep = before && !/\s$/.test(before) ? ' ' : '';
  inputEl.value = before + sep + text + inputEl.value.slice(end);
  const pos = (before + sep + text).length;
  inputEl.setSelectionRange(pos, pos);
  autoGrow();
  inputEl.focus();
}

// ---------- host xabarlari ----------
function showNotice(hasKey: boolean): void {
  if (hasKey) {
    noticeEl.hidden = true;
    return;
  }
  noticeEl.hidden = false;
  noticeEl.innerHTML = 'API kalit kiritilmagan. <button id="setkey">Kalitni kiritish</button>';
  $('setkey').addEventListener('click', () => vscode.postMessage({ type: 'setApiKey' }));
}

window.addEventListener('message', (event: MessageEvent<HostMessage>) => {
  const msg = event.data;
  switch (msg.type) {
    case 'init':
      resetView();
      models = msg.models;
      currentModel = msg.model;
      modelState = msg.modelState;
      currentMode = msg.mode;
      renderChips();
      titleEl.textContent = msg.title;
      loadMessages(msg.messages);
      hasKeyNow = msg.hasKey;
      showNotice(msg.hasKey);
      includeContext = msg.includeContext;
      renderCtx();
      setBusy(msg.busy);
      if (!msg.onboarded) renderOnboarding(msg.hasKey);
      else if (currentPanel() === 'onboarding') closePanels();
      break;
    case 'onboarding':
      renderOnboarding(msg.hasKey);
      break;
    case 'key_status': {
      hasKeyNow = msg.hasKey;
      showNotice(msg.hasKey);
      const b = document.getElementById('ob-key');
      if (b && msg.hasKey) {
        b.textContent = '✓ Kalit kiritilgan — o‘zgartirish';
        b.className = 'secondary';
      }
      break;
    }
    case 'permissions_state':
      permState = msg.state;
      renderPermissions();
      if (msg.open) openPanel('perm');
      break;
    case 'permission_resolved':
      {
        const p = pendingPerms.get(msg.id);
        if (p) {
          finishPermission(p);
          markPermission(p.el, msg.behavior === 'allow', msg.note ?? 'diff oynasida');
          updateThinking();
        }
      }
      break;
    case 'editor_context':
      ctxLabel = msg.label;
      renderCtx();
      break;
    case 'attachments':
      addImages(msg.images);
      break;
    case 'insert_text':
      insertAtCaret(msg.text);
      break;
    case 'set_input':
      inputEl.value = msg.text;
      autoGrow();
      inputEl.focus();
      break;
    case 'notice':
      addSystem(msg.text);
      break;
    case 'reset':
      resetView();
      break;
    case 'title':
      titleEl.textContent = msg.title;
      break;
    case 'session_loaded':
      resetView();
      titleEl.textContent = msg.title;
      loadMessages(msg.messages);
      setBusy(false);
      break;
    case 'sessions':
      sessions = msg.sessions;
      activeSessionId = msg.activeId;
      renderHistory();
      if (awaitingList || msg.open) {
        // foydalanuvchi so'ragan (tugma/slash) yoki host buyrug'i (hbAi.history)
        openPanel('history');
        historySearch.focus();
      }
      awaitingList = false;
      break;
    case 'model_changed': {
      const changed = currentModel !== '' && currentModel !== msg.model;
      models = msg.models;
      currentModel = msg.model;
      modelState = msg.modelState;
      renderChips();
      if (menu?.kind === 'model') {
        closeMenu();
        openModelMenu();
      }
      if (changed && hasMessages) addSystem(`Model almashtirildi: **${esc(shortModel(msg.model))}**`);
      break;
    }
    case 'mode_changed':
      currentMode = msg.mode;
      renderChips();
      break;
    case 'files':
      showMentionResults(msg.query, msg.files);
      break;
    case 'busy':
      setBusy(msg.busy);
      break;
    case 'user_message':
      currentGroup = null;
      endStreaming();
      addBubble('user', msg.message.content, { id: msg.message.id, context: msg.message.context });
      hasMessages = true;
      scrollDown(true);
      break;
    case 'permission':
      showPermission(msg.request);
      break;
    case 'event': {
      const ev = msg.event;
      switch (ev.type) {
        case 'thinking_delta':
          addThinking(ev.text);
          break;
        case 'assistant_text_delta':
          endThinking();
          if (!streamingEl) {
            currentGroup = null;
            const b = addBubble('assistant', '');
            streamingEl = b.root;
            streamingBody = b.body;
            streamingEl.classList.add('streaming');
            streamingText = '';
            updateThinking();
          }
          streamingText += ev.text;
          if (streamingBody && streamingEl) {
            streamingBody.innerHTML = renderMarkdown(streamingText);
            rawText.set(streamingEl, streamingText);
          }
          scrollDown();
          break;
        case 'assistant_message':
          if (streamingEl && streamingBody) {
            streamingBody.innerHTML = renderMarkdown(ev.text);
            rawText.set(streamingEl, ev.text);
            endStreaming();
          } else {
            currentGroup = null;
            addBubble('assistant', ev.text);
          }
          hasMessages = true;
          updateThinking();
          scrollDown();
          break;
        case 'tool_started':
          endThinking();
          endStreaming();
          startTool(ev.toolUseId, ev.toolName, ev.summary, ev.filePath);
          updateThinking();
          break;
        case 'tool_input': {
          if (ev.toolName === 'TodoWrite') {
            renderTodos(ev.input);
            break;
          }
          const t = tools.get(ev.toolUseId);
          if (t) {
            t.input = ev.input;
            renderTool(t);
          } else {
            earlyInputs.set(ev.toolUseId, ev.input);
          }
          break;
        }
        case 'tool_completed': {
          const t = tools.get(ev.toolUseId);
          if (t) {
            t.status = 'done';
            t.output = ev.outputSummary;
            t.diff = ev.diff;
            renderTool(t);
            scrollDown();
          }
          break;
        }
        case 'tool_failed': {
          const t = tools.get(ev.toolUseId);
          if (t) {
            t.status = 'failed';
            t.output = ev.errorSummary;
            renderTool(t);
          }
          break;
        }
        case 'usage_updated': {
          const u = ev.usage;
          const cost = u.totalCostUsd !== undefined ? ` · $${u.totalCostUsd.toFixed(4)}` : '';
          usageEl.textContent = `↑ ${u.inputTokens} · ↓ ${u.outputTokens}${cost}`;
          break;
        }
        case 'agent_error': {
          endStreaming();
          currentGroup = null;
          const el = document.createElement('div');
          el.className = 'card error';
          el.innerHTML = `<div class="card-title">⚠ ${esc(ev.title)}</div><div>${esc(ev.message)}</div>${ev.guidance
            .map((g) => `<div class="muted">${esc(g)}</div>`)
            .join('')}`;
          appendEl(el);
          scrollDown(true);
          break;
        }
        default:
          break;
      }
      break;
    }
  }
});

vscode.postMessage({ type: 'ready' });
