/** Rejalashtirilgan vazifalar uchun sof (vscode'siz) mantiq — testlanadi. */

export interface ScheduledTask {
  id: string;
  name: string;
  prompt: string;
  /** "HH:MM" (mahalliy vaqt). */
  time: string;
  /** Hafta kunlari: 0 = Yakshanba … 6 = Shanba. Bo'sh — har kuni. */
  days: number[];
  enabled: boolean;
  /** Oxirgi ishga tushgan kun (mahalliy, YYYY-MM-DD). */
  lastRun?: string;
}

export const DAY_NAMES = ['Yak', 'Dush', 'Sesh', 'Chor', 'Pay', 'Jum', 'Shan'];

export function parseTime(s: string): { h: number; m: number } | null {
  const m = /^\s*([01]?\d|2[0-3]):([0-5]\d)\s*$/.exec(s);
  return m ? { h: Number(m[1]), m: Number(m[2]) } : null;
}

export function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function runsOn(task: ScheduledTask, d: Date): boolean {
  return task.days.length === 0 || task.days.includes(d.getDay());
}

/**
 * Vazifa hozir ishga tushishi kerakmi: bugun uning kuni, belgilangan vaqt o'tgan
 * va bugun hali ishlamagan. VS Code vaqtdan keyin ochilsa ham o'sha kuni bir marta ishlaydi.
 */
export function isDue(task: ScheduledTask, now: Date): boolean {
  if (!task.enabled) return false;
  const t = parseTime(task.time);
  if (!t || !runsOn(task, now)) return false;
  if (task.lastRun === localDate(now)) return false;
  return now.getHours() * 60 + now.getMinutes() >= t.h * 60 + t.m;
}

/** Keyingi ishga tushish vaqti (ko'rsatish uchun). */
export function nextRun(task: ScheduledTask, now: Date): Date | null {
  const t = parseTime(task.time);
  if (!t || !task.enabled) return null;
  for (let i = 0; i < 8; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, t.h, t.m, 0, 0);
    if (!runsOn(task, d)) continue;
    if (i === 0 && (task.lastRun === localDate(now) || d.getTime() < now.getTime())) {
      if (task.lastRun !== localDate(now) && d.getTime() < now.getTime()) return now; // hozir bajariladi
      continue;
    }
    return d;
  }
  return null;
}

export function describeDays(days: number[]): string {
  if (days.length === 0 || days.length === 7) return 'har kuni';
  const s = [...days].sort();
  if (s.join() === '1,2,3,4,5') return 'ish kunlari';
  return s.map((d) => DAY_NAMES[d]).join(', ');
}
