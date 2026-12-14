/**
 * Faollik tarixi (audit) uchun sof funksiyalar: o'zgargan maydonlar farqi va
 * maxfiy qiymatlarni yashirish. Bazaga murojaat yo'q (`node --test` da ishlaydi).
 */

export const AUDIT_ACTIONS = [
  'CREATE',
  'UPDATE',
  'DELETE',
  'ARCHIVE',
  'RESTORE',
  'CANCEL',
  'REFUND',
  'SEND',
  'LOGIN',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  CREATE: "Qo'shildi",
  UPDATE: "O'zgartirildi",
  DELETE: "O'chirildi",
  ARCHIVE: 'Arxivlandi',
  RESTORE: 'Tiklandi',
  CANCEL: 'Bekor qilindi',
  REFUND: 'Qaytarildi',
  SEND: 'Yuborildi',
  LOGIN: 'Tizimga kirdi',
};

export const REDACTED = '[yashirin]';

/**
 * Kalit nomi bo'yicha maxfiy maydonlar: parol, xesh, token, kalit, sir, shifrlangan
 * (sealed) qiymatlar, cookie. Qiymat hech qachon saqlanmaydi, faqat o'zgargani belgilanadi.
 */
const SECRET_WORDS = new Set([
  'pass',
  'passwd',
  'password',
  'passwords',
  'passphrase',
  'passport',
  'hash',
  'hashed',
  'token',
  'tokens',
  'secret',
  'secrets',
  'sealed',
  'credential',
  'credentials',
  'cookie',
  'cookies',
  'authorization',
  'otp',
  'cvv',
  'cvc',
  'pin',
  'apikey',
  'privatekey',
]);
const SECRET_COMPOUND = /(api[_-]?key|private[_-]?key|pin[_-]?code|card[_-]?number)/i;

/** camelCase / snake_case / kebab-case kalitni so'zlarga ajratadi */
function keyWords(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s_\-.]+/)
    .map((w) => w.toLowerCase())
    .filter(Boolean);
}

export function isSecretKey(key: string): boolean {
  if (SECRET_COMPOUND.test(key)) return true;
  return keyWords(key).some((w) => SECRET_WORDS.has(w));
}

/** Har doim tashlab yuboriladigan texnik maydonlar */
const IGNORED_KEYS = new Set(['updatedAt', 'updated_at']);

const MAX_STRING = 500;
const MAX_ARRAY = 50;
const MAX_DEPTH = 4;

/** JSON'ga mos, maxfiy qiymatlari yashirilgan, qisqartirilgan nusxa */
export function sanitizeValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'string') return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'function' || typeof value === 'symbol') return null;
  if (depth >= MAX_DEPTH) return '[…]';
  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_ARRAY).map((v) => sanitizeValue(v, depth + 1));
    if (value.length > MAX_ARRAY) items.push(`… +${value.length - MAX_ARRAY}`);
    return items;
  }
  if (typeof value === 'object') {
    // Prisma Decimal va shunga o'xshash: toJSON bo'lsa shuni olamiz
    const withJson = value as { toJSON?: () => unknown };
    if (typeof withJson.toJSON === 'function' && !(value.constructor === Object)) {
      return sanitizeValue(withJson.toJSON(), depth);
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (IGNORED_KEYS.has(k)) continue;
      out[k] = isSecretKey(k) ? (v === null || v === undefined ? null : REDACTED) : sanitizeValue(v, depth + 1);
    }
    return out;
  }
  return null;
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(sanitizeRaw(a)) === JSON.stringify(sanitizeRaw(b));
}

/** Solishtirish uchun (maxfiy qiymatlarni ham hisobga oladi, lekin natijaga chiqmaydi) */
function sanitizeRaw(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (value === undefined) return null;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const withJson = value as { toJSON?: () => unknown };
    if (typeof withJson.toJSON === 'function' && value.constructor !== Object) return withJson.toJSON();
    const keys = Object.keys(value as Record<string, unknown>).sort();
    return Object.fromEntries(keys.map((k) => [k, sanitizeRaw((value as Record<string, unknown>)[k])]));
  }
  if (Array.isArray(value)) return value.map(sanitizeRaw);
  return value;
}

type Rec = Record<string, unknown>;

function asRecord(value: unknown): Rec | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : null;
}

/**
 * Oldin → keyin farqi.
 *  - ikkalasi ham bor: faqat o'zgargan maydonlar (ikki tomonda ham);
 *  - faqat `after` (yaratish): hamma bo'sh bo'lmagan maydonlar;
 *  - faqat `before` (o'chirish): hamma bo'sh bo'lmagan maydonlar.
 * Maxfiy maydon o'zgarsa ikkala tomonda ham `[yashirin]` yoziladi.
 * `changed` = false bo'lsa yozishga arzimaydi.
 */
export function diffFields(
  before: unknown,
  after: unknown,
  opts: { ignore?: string[] } = {}
): { before: Rec | null; after: Rec | null; changed: boolean } {
  const ignore = new Set([...(opts.ignore ?? []), ...IGNORED_KEYS]);
  const b = asRecord(before);
  const a = asRecord(after);

  const snapshot = (rec: Rec): Rec => {
    const out: Rec = {};
    for (const [k, v] of Object.entries(rec)) {
      if (ignore.has(k) || v === null || v === undefined) continue;
      out[k] = isSecretKey(k) ? REDACTED : sanitizeValue(v, 1);
    }
    return out;
  };

  if (b && a) {
    const ob: Rec = {};
    const oa: Rec = {};
    const keys = new Set([...Object.keys(b), ...Object.keys(a)]);
    for (const k of keys) {
      if (ignore.has(k)) continue;
      // Faqat ikkala tomonda ham mavjud (yoki biri aniq null) maydonlar solishtiriladi:
      // `after` da umuman bo'lmagan maydon o'zgarmagan deb olinadi.
      if (!(k in a)) continue;
      if (same(b[k], a[k])) continue;
      if (isSecretKey(k)) {
        ob[k] = b[k] === null || b[k] === undefined ? null : REDACTED;
        oa[k] = a[k] === null || a[k] === undefined ? null : REDACTED;
      } else {
        ob[k] = sanitizeValue(b[k], 1);
        oa[k] = sanitizeValue(a[k], 1);
      }
    }
    const changed = Object.keys(oa).length > 0;
    return { before: changed ? ob : null, after: changed ? oa : null, changed };
  }
  if (a) {
    const s = snapshot(a);
    return { before: null, after: s, changed: true };
  }
  if (b) {
    const s = snapshot(b);
    return { before: s, after: null, changed: true };
  }
  return { before: null, after: null, changed: false };
}

/** Faqat ko'rsatilgan maydonlarni oladi (keraksiz yoki katta maydonlarsiz yozish uchun) */
export function pick<T extends Rec>(rec: T | null | undefined, keys: (keyof T & string)[]): Rec | null {
  if (!rec) return null;
  const out: Rec = {};
  for (const k of keys) if (k in rec) out[k] = rec[k];
  return out;
}

export function isAuditAction(value: unknown): value is AuditAction {
  return typeof value === 'string' && (AUDIT_ACTIONS as readonly string[]).includes(value);
}

/** Qisqa matn (summary) uchun: bo'sh joylarni qisqartirib, uzunligini cheklaydi */
export function clipSummary(text: string, max = 300): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}
