import { describe, expect, it } from 'vitest';
import { describeDays, isDue, localDate, nextRun, parseTime, type ScheduledTask } from '../extension/src/scheduleUtils.js';

const task = (o: Partial<ScheduledTask> = {}): ScheduledTask => ({
  id: 't',
  name: 'Review',
  prompt: 'p',
  time: '09:00',
  days: [],
  enabled: true,
  ...o,
});
// 2026-12-02 — chorshanba (getDay() = 3)
const at = (h: number, m = 0, day = 2) => new Date(2026, 11, day, h, m);

describe('rejalashtiruvchi', () => {
  it('vaqt kelguncha emas, kelgach bir marta', () => {
    expect(isDue(task(), at(8, 59))).toBe(false);
    expect(isDue(task(), at(9, 0))).toBe(true);
    expect(isDue(task(), at(14, 30))).toBe(true); // VS Code kechroq ochilsa ham o'sha kuni ishlaydi
    expect(isDue(task({ lastRun: localDate(at(9)) }), at(9, 5))).toBe(false);
    expect(isDue(task({ lastRun: '2026-12-01' }), at(9, 5))).toBe(true);
  });

  it('kunlar va o‘chirilgan vazifa', () => {
    expect(isDue(task({ days: [1, 2, 4, 5] }), at(10))).toBe(false); // chorshanba yo'q
    expect(isDue(task({ days: [3] }), at(10))).toBe(true);
    expect(isDue(task({ enabled: false }), at(10))).toBe(false);
  });

  it('keyingi ishga tushish', () => {
    expect(nextRun(task(), at(8))?.getHours()).toBe(9);
    expect(nextRun(task({ lastRun: localDate(at(9)) }), at(10))?.getDate()).toBe(3);
    // shanba-yakshanba yo'q: juma 10:00 dan keyin → dushanba
    const fri = new Date(2026, 11, 4, 10);
    const n = nextRun(task({ days: [1, 2, 3, 4, 5], lastRun: localDate(fri) }), fri);
    expect(n?.getDay()).toBe(1);
  });

  it('formatlar', () => {
    expect(parseTime('9:05')).toEqual({ h: 9, m: 5 });
    expect(parseTime('24:00')).toBeNull();
    expect(describeDays([])).toBe('har kuni');
    expect(describeDays([1, 2, 3, 4, 5])).toBe('ish kunlari');
  });
});
