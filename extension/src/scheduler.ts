import crypto from 'node:crypto';
import * as vscode from 'vscode';
import { DAY_NAMES, describeDays, isDue, localDate, nextRun, parseTime, type ScheduledTask } from './scheduleUtils.js';

const KEY = 'hbAi.scheduledTasks';
const TICK_MS = 60_000;

/** Vazifani bajaradigan tomon (ChatProvider). true — ishga tushdi; false — band, keyinroq. */
export type TaskRunner = (task: ScheduledTask) => Promise<boolean>;

/**
 * Rejalashtirilgan vazifalar: masalan "har kuni 09:00 da backend o'zgarishlarini tekshir".
 * Vazifalar shu loyiha uchun, faqat shu kompyuterda saqlanadi (workspaceState) — repo orqali
 * avtomatik ishga tushadigan prompt "yozib qo'yib" bo'lmaydi. VS Code ochiq bo'lishi kerak.
 */
export class Scheduler implements vscode.Disposable {
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private readonly ctx: vscode.ExtensionContext,
    private readonly run: TaskRunner,
  ) {}

  start(): void {
    // ishga tushgandan biroz keyin birinchi tekshiruv (o'tkazib yuborilgan ertalabki vazifa uchun)
    setTimeout(() => void this.tick(), 15_000);
    this.timer = setInterval(() => void this.tick(), TICK_MS);
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
  }

  list(): ScheduledTask[] {
    return this.ctx.workspaceState.get<ScheduledTask[]>(KEY, []);
  }

  private async save(list: ScheduledTask[]): Promise<void> {
    await this.ctx.workspaceState.update(KEY, list);
  }

  private async update(id: string, patch: Partial<ScheduledTask>): Promise<void> {
    await this.save(this.list().map((t) => (t.id === id ? { ...t, ...patch } : t)));
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    if (!vscode.workspace.isTrusted) return;
    const now = new Date();
    const due = this.list().find((t) => isDue(t, now));
    if (!due) return;
    this.running = true;
    try {
      // Ikki marta ishlamasligi uchun avval belgilaymiz; band bo'lsa qaytaramiz.
      await this.update(due.id, { lastRun: localDate(now) });
      const started = await this.run(due);
      if (!started) await this.update(due.id, { lastRun: due.lastRun });
    } finally {
      this.running = false;
    }
  }

  async runNow(task: ScheduledTask): Promise<void> {
    const started = await this.run(task);
    if (!started) void vscode.window.showWarningMessage('HB AI band — joriy javob tugagach qayta urinib ko‘ring.');
    else await this.update(task.id, { lastRun: localDate(new Date()) });
  }

  // ---------- UI ----------
  async manage(): Promise<void> {
    type Item = vscode.QuickPickItem & { task?: ScheduledTask; add?: boolean };
    const now = new Date();
    const items: Item[] = this.list().map((t) => {
      const nx = nextRun(t, now);
      return {
        label: `${t.enabled ? '$(clock)' : '$(circle-slash)'} ${t.name}`,
        description: `${t.time} · ${describeDays(t.days)}${t.enabled ? '' : ' · o‘chirilgan'}`,
        detail: `${t.prompt.slice(0, 110)}${t.prompt.length > 110 ? '…' : ''}${nx ? `  —  keyingisi: ${nx.toLocaleString()}` : ''}`,
        task: t,
      };
    });
    items.push({ label: '$(add) Yangi vazifa qo‘shish…', add: true });
    const pick = await vscode.window.showQuickPick(items, {
      title: 'HB AI — rejalashtirilgan vazifalar (shu loyiha)',
      placeHolder: 'VS Code ochiq bo‘lsa, belgilangan vaqtda avtomatik ishga tushadi',
      matchOnDetail: true,
    });
    if (!pick) return;
    if (pick.add) return this.edit();
    if (pick.task) return this.taskActions(pick.task);
  }

  private async taskActions(t: ScheduledTask): Promise<void> {
    const actions = [
      { label: '$(play) Hozir ishga tushirish', id: 'run' },
      { label: t.enabled ? '$(debug-pause) O‘chirib qo‘yish' : '$(check) Yoqish', id: 'toggle' },
      { label: '$(edit) Tahrirlash', id: 'edit' },
      { label: '$(trash) O‘chirish', id: 'delete' },
    ];
    const a = await vscode.window.showQuickPick(actions, { title: `⏰ ${t.name}` });
    if (!a) return;
    if (a.id === 'run') await this.runNow(t);
    if (a.id === 'toggle') await this.update(t.id, { enabled: !t.enabled });
    if (a.id === 'edit') await this.edit(t);
    if (a.id === 'delete') await this.save(this.list().filter((x) => x.id !== t.id));
  }

  async edit(existing?: ScheduledTask): Promise<void> {
    const name = await vscode.window.showInputBox({
      title: 'Vazifa nomi',
      value: existing?.name ?? 'Ertalabki backend review',
      ignoreFocusOut: true,
      validateInput: (v) => (v.trim() ? undefined : 'Nom kiriting'),
    });
    if (!name) return;
    const prompt = await vscode.window.showInputBox({
      title: 'HB AI nima qilsin? (prompt)',
      value:
        existing?.prompt ??
        'Loyiha qoidalaridagi ertalabki review’ni bajar: backend o‘zgarishlar jurnali, swagger/spec’lar va yangi endpointlarni tekshir. Yangilik bo‘lsa qisqa ro‘yxat qil va frontendga ta’sirini yoz; bo‘lmasa “yangilik yo‘q” de.',
      ignoreFocusOut: true,
      validateInput: (v) => (v.trim().length >= 5 ? undefined : 'Promptni yozing'),
    });
    if (!prompt) return;
    const time = await vscode.window.showInputBox({
      title: 'Soat nechada? (HH:MM)',
      value: existing?.time ?? '09:00',
      ignoreFocusOut: true,
      validateInput: (v) => (parseTime(v) ? undefined : 'Format: 09:00'),
    });
    if (!time) return;
    const dayItems = DAY_NAMES.map((label, i) => ({ label, i, picked: existing ? existing.days.length === 0 || existing.days.includes(i) : i >= 1 && i <= 5 }));
    const order = [1, 2, 3, 4, 5, 6, 0].map((i) => dayItems[i]!);
    const days = await vscode.window.showQuickPick(order, {
      title: 'Qaysi kunlari? (hammasi = har kuni)',
      canPickMany: true,
      ignoreFocusOut: true,
    });
    if (!days || days.length === 0) return;
    const t: ScheduledTask = {
      id: existing?.id ?? crypto.randomUUID(),
      name: name.trim(),
      prompt: prompt.trim(),
      time: time.trim().padStart(5, '0'),
      days: days.length === 7 ? [] : days.map((d) => d.i),
      enabled: existing?.enabled ?? true,
      lastRun: existing?.lastRun,
    };
    // Yangi vazifa bugungi vaqti o'tib ketgan bo'lsa — darhol emas, keyingi safar ishlaydi
    // ("Hozir ishga tushirish" bilan darhol sinash mumkin).
    if (!existing && isDue(t, new Date())) t.lastRun = localDate(new Date());
    const list = this.list().filter((x) => x.id !== t.id);
    await this.save([...list, t]);
    const nx = nextRun(t, new Date());
    void vscode.window.showInformationMessage(
      `HB AI: “${t.name}” saqlandi — ${t.time}, ${describeDays(t.days)}.${nx ? ` Keyingisi: ${nx.toLocaleString()}.` : ''} VS Code ochiq bo‘lishi kerak.`,
    );
  }
}
