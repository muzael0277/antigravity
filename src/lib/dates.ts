/**
 * Sana yordamchilari — mahalliy (Toshkent) vaqt bo'yicha.
 * `toISOString()` UTC qaytaradi va 00:00–05:00 oralig'ida kechagi sanani beradi,
 * shuning uchun hamma joyda shu funksiyalardan foydalanamiz.
 */
const pad = (n: number) => String(n).padStart(2, '0');

/** "YYYY-MM-DD" (mahalliy vaqt) */
export function localDateString(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "YYYY-MM" (mahalliy vaqt) */
export function localMonthString(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** Ko'rsatish uchun: ISO vaqtni Toshkent vaqtida "DD.MM.YYYY, HH:MM" ko'rinishida chiqaradi */
export function formatDateTimeTashkent(iso: string | Date): string {
  return new Date(iso).toLocaleString('ru-RU', {
    timeZone: 'Asia/Tashkent',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Server tomonda: Toshkent vaqti bo'yicha bugungi sana / oy (UTC+5, DST yo'q). */
export function tashkentNow(): Date {
  const now = new Date();
  return new Date(now.getTime() + (5 * 60 + now.getTimezoneOffset()) * 60_000);
}

export const isDateString = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

export const isMonthString = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

/** Toshkent (UTC+5) bo'yicha oyning UTC boshlanish va tugash vaqti */
export function monthRangeUtc(month: string) {
  const [y, m] = month.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1, -5, 0, 0, 0));
  const end = new Date(Date.UTC(y, m, 1, -5, 0, 0, 0));
  return { start, end };
}

/** Oxirgi N ta oy ("YYYY-MM") ro'yxati, eskidan yangiga */
export function lastNMonths(n: number, ref: Date = tashkentNow()): string[] {
  const result: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(ref.getFullYear(), ref.getMonth() - i, 1);
    result.push(localMonthString(d));
  }
  return result;
}

/** Toshkent (UTC+5) bo'yicha joriy kunning UTC boshlanish va tugash vaqti */
export function todayRangeUtc(): { start: Date; end: Date } {
  const t = tashkentNow();
  const start = new Date(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate(), -5, 0, 0, 0));
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
}
