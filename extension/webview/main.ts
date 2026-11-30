import type { ChatMessage, DiffPreview } from '../../src/app/types.js';
import type {
  HostMessage,
  ModelOption,
  PermissionModeId,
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

const DEFAULT_TITLE = 'Yangi suhbat';

const MODE_LABELS: Record<PermissionModeId, { label: string; desc: string }> = {
  default: { label: 'Ruxsat so‘rash', desc: 'Har bir amal uchun so‘raydi' },
  acceptEdits: { label: 'Tahrirni avto', desc: 'Fayl tahrirlarini avtomatik qabul qiladi' },
  plan: { label: 'Reja rejimi', desc: 'Faqat o‘qiydi va reja tuzadi' },
};
const MODE_ORDER: PermissionModeId[] = ['default', 'acceptEdits', 'plan'];

const COMMANDS = [
  { id: 'new', label: '/new', desc: 'Yangi suhbat boshlash' },
  { id: 'clear', label: '/clear', desc: 'Suhbatni tozalash (yangi suhbat)' },
  { id: 'history', label: '/history', desc: 'Suhbatlar tarixi' },
  { id: 'model', label: '/model', desc: 'Modelni almashtirish' },
  { id: 'mode', label: '/mode', desc: 'Ruxsat rejimini almashtirish' },
  { id: 'help', label: '/help', desc: 'Yordam' },
];

// ---------- holat ----------
let models: ModelOption[] = [];
let currentModel = '';
let currentMode: PermissionModeId = 'default';
let busy = false;
let hasMessages = false;
let stick = true; // pastga yopishib turish (foydalanuvchi yuqoriga skroll qilsa o'chadi)
let sessions: SessionMeta[] = [];
let activeSessionId: string | null = null;
let awaitingList = false;

let streamingEl: HTMLElement | null = null;
let streamingBody: HTMLElement | null = null;
let streamingText = '';
let thinkingEl: HTMLElement | null = null;
let currentGroup: ToolGroup | null = null;
let todoEl: HTMLElement | null = null;
let pendingPermEl: { el: HTMLElement; id: string } | null = null;

interface ToolGroup {
  el: HTMLElement;
  body: HTMLElement;
  head: HTMLButtonElement;
  count: number;
  userToggled: boolean;
}
interface ToolState {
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
  emptyEl.hidden = hasContent || appEl.classList.contains('show-history');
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
  return label.replace(/^Claude\s+/i, '').replace(/\s*\(Default\)/i, '');
}

function renderChips(): void {
  modelBtn.textContent = `${shortModel(currentModel)} ▾`;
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
function addBubble(role: ChatMessage['role'], text: string): { root: HTMLElement; body: HTMLElement } {
  const root = document.createElement('div');
  root.className = `msg ${role}`;
  const body = document.createElement('div');
  body.className = 'md';
  body.innerHTML = role === 'user' ? esc(text).replace(/\n/g, '<br>') : renderMarkdown(text);
  root.appendChild(body);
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
  const want = busy && !streamingEl && !pendingPermEl;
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
  const t: ToolState = { el, name, summary, filePath, status: 'running', input: earlyInputs.get(id) };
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
function showPermission(req: SerializablePermission): void {
  currentGroup = null;
  const warn = req.highRiskCommand
    ? `<div class="warn">Xavfli buyruq: ${esc(req.highRiskReason ?? '')}</div>`
    : req.outsideRoot
      ? '<div class="warn">Loyiha papkasidan tashqarida!</div>'
      : '';
  const el = document.createElement('div');
  el.className = 'card permission';
  el.innerHTML = `<div class="card-title">HB AI ruxsat so‘ramoqda: <b>${esc(req.toolName)}</b></div>
     <div class="perm-sum">${esc(req.summary)}</div>${warn}
     <details><summary>Tafsilot</summary><pre><code>${esc(req.inputPreview)}</code></pre></details>
     <div class="actions">
       <button data-a="allow">Ruxsat <kbd>1</kbd></button>
       <button data-a="always" class="secondary">Doim ruxsat (sessiya) <kbd>2</kbd></button>
       <button data-a="deny" class="secondary">Rad etish <kbd>3</kbd></button>
     </div>`;
  appendEl(el);
  pendingPermEl = { el, id: req.id };
  updateThinking();
  el.querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
    b.addEventListener('click', () => resolvePermission(b.dataset['a'] ?? 'deny')),
  );
  scrollDown(true);
}

function resolvePermission(action: string): void {
  if (!pendingPermEl) return;
  const { el, id } = pendingPermEl;
  pendingPermEl = null;
  vscode.postMessage({ type: 'permission', id, behavior: action === 'deny' ? 'deny' : 'allow', always: action === 'always' });
  el.querySelector('.actions')!.innerHTML = `<span class="muted">${action === 'deny' ? '✕ Rad etildi' : '✓ Ruxsat berildi'}</span>`;
  el.classList.add('resolved');
  updateThinking();
}

// ---------- holat o'zgarishi ----------
function setBusy(b: boolean): void {
  busy = b;
  sendBtn.hidden = b;
  stopBtn.hidden = !b;
  inputEl.disabled = b;
  if (!b) {
    endStreaming();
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
  thinkingEl = null;
  currentGroup = null;
  todoEl = null;
  pendingPermEl = null;
  usageEl.textContent = '';
  titleEl.textContent = DEFAULT_TITLE;
  hasMessages = false;
  stick = true;
  closeHistory();
  syncEmpty();
}

function loadMessages(list: ChatMessage[]): void {
  for (const m of list) addBubble(m.role, m.content);
  hasMessages = list.length > 0;
  scrollDown(true);
}

function send(): void {
  const text = inputEl.value.trim();
  if (!text || busy) return;
  inputEl.value = '';
  autoGrow();
  closeMenu();
  vscode.postMessage({ type: 'send', text });
}

// ---------- menyu (model / rejim / slash / @) ----------
interface MenuItem {
  id: string;
  label: string;
  desc?: string;
  checked?: boolean;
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
    .map(
      (it, i) =>
        `<div class="menu-item${i === menu!.index ? ' active' : ''}" role="option" data-i="${i}"><span class="mi-check">${it.checked ? '✓' : ''}</span><span class="mi-label">${esc(it.label)}</span>${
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
  const checked = items.findIndex((x) => x.checked);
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
  if (t) pickMenu(Number(t.dataset['i']));
});

function openModelMenu(): void {
  if (menu?.kind === 'model') return closeMenu();
  showMenu(
    'model',
    models.map((m) => ({ id: m.id, label: m.label, desc: m.description, checked: m.id === currentModel })),
    (it) => vscode.postMessage({ type: 'setModel', model: it.id }),
  );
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
    case 'help':
      addSystem(
        [
          '**HB AI buyruqlari**',
          ...COMMANDS.map((c) => `- \`${c.label}\` — ${c.desc}`),
          '',
          '- `@fayl` — faylni eslatib o‘tish',
          '- `Shift+Tab` — ruxsat rejimini almashtirish',
          '- `Esc` — to‘xtatish',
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

function closeHistory(): void {
  appEl.classList.remove('show-history');
  historyPanel.hidden = true;
  syncEmpty();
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
historyBtn.addEventListener('click', () => (appEl.classList.contains('show-history') ? closeHistory() : openHistory()));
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
  const inField = (e.target as HTMLElement | null)?.closest('textarea, input') !== null;
  if (e.key === 'Escape') {
    if (menu) closeMenu();
    else if (appEl.classList.contains('show-history')) closeHistory();
    else if (busy) vscode.postMessage({ type: 'stop' });
    return;
  }
  if (pendingPermEl && !inField && ['1', '2', '3'].includes(e.key)) {
    e.preventDefault();
    resolvePermission(e.key === '1' ? 'allow' : e.key === '2' ? 'always' : 'deny');
  }
});
document.addEventListener('mousedown', (e) => {
  if (menu && (menu.kind === 'model' || menu.kind === 'mode') && !(e.target as HTMLElement).closest('#menu, #model, #mode')) closeMenu();
});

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
      currentMode = msg.mode;
      renderChips();
      titleEl.textContent = msg.title;
      loadMessages(msg.messages);
      showNotice(msg.hasKey);
      setBusy(msg.busy);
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
        appEl.classList.add('show-history');
        historyPanel.hidden = false;
        emptyEl.hidden = true;
        historySearch.focus();
      }
      awaitingList = false;
      break;
    case 'model_changed': {
      const changed = currentModel !== '' && currentModel !== msg.model;
      models = msg.models;
      currentModel = msg.model;
      renderChips();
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
      addBubble('user', msg.message.content);
      hasMessages = true;
      scrollDown(true);
      break;
    case 'permission':
      showPermission(msg.request);
      break;
    case 'event': {
      const ev = msg.event;
      switch (ev.type) {
        case 'assistant_text_delta':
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
