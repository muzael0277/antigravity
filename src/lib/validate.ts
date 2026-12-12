/** Kiruvchi ma'lumotlarni tekshirish uchun kichik yordamchilar */

/** Faqat http(s) havolalarni qabul qiladi (javascript: kabi xavfli havolalarni rad etadi) */
export function safeUrl(value: unknown): string | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.toString().slice(0, 2000);
  } catch {
    return null;
  }
}

/** Postgres INT chegarasi (pul summalari so'mda) */
export const MAX_MONEY = 2_000_000_000;

/** Pul summasini butun songa aylantiradi; noto'g'ri bo'lsa null */
export function parseMoney(value: unknown, { allowZero = false } = {}): number | null {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const r = Math.round(n);
  if (r < 0 || r > MAX_MONEY || (!allowZero && r === 0)) return null;
  return r;
}

/** Matnni kesib, bo'sh bo'lsa null qaytaradi */
export function cleanText(value: unknown, max = 2000): string | null {
  const s = String(value ?? '').trim();
  return s ? s.slice(0, max) : null;
}
