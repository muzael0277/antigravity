import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Phase 13 — Telegram Mini App (sof mantiq: `@/` va DB yo'q).
 * 1) `initData` imzosini Telegram qoidasi bo'yicha tekshirish (bot tokeni bilan HMAC-SHA256);
 * 2) markaz brendingi (nom, rang, logo, salomlashuv, ko'rinadigan modullar, aloqa);
 * 3) rolga qarab modullar ro'yxati.
 * Foydalanuvchi shaxsi FAQAT tekshirilgan initData dan olinadi — frontend yuborgan ID'ga ishonilmaydi.
 */

export const DEFAULT_MAX_AGE_SEC = 24 * 60 * 60;
const FUTURE_SKEW_SEC = 60;

export interface TelegramWebAppUser {
  id: string;
  firstName: string;
  lastName: string | null;
  username: string | null;
}
export type InitDataResult =
  | { ok: true; user: TelegramWebAppUser; authDate: number }
  | { ok: false; reason: 'EMPTY' | 'NO_HASH' | 'BAD_HASH' | 'NO_AUTH_DATE' | 'EXPIRED' | 'NO_USER' | 'NO_TOKEN' };

export function initDataHash(params: URLSearchParams, botToken: string): { expected: string; given: string | null } {
  const given = params.get('hash');
  const pairs: string[] = [];
  for (const [k, v] of params) if (k !== 'hash') pairs.push(`${k}=${v}`);
  pairs.sort();
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(pairs.join('\n')).digest('hex');
  return { expected, given };
}

/** Telegram Mini App `initData` qatorini tekshiradi */
export function verifyInitData(
  initData: unknown,
  botToken: string,
  nowSec: number,
  maxAgeSec = DEFAULT_MAX_AGE_SEC
): InitDataResult {
  if (typeof initData !== 'string' || !initData || initData.length > 4096) return { ok: false, reason: 'EMPTY' };
  if (!botToken) return { ok: false, reason: 'NO_TOKEN' };
  const params = new URLSearchParams(initData);
  const { expected, given } = initDataHash(params, botToken);
  if (!given) return { ok: false, reason: 'NO_HASH' };
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(given, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: 'BAD_HASH' };
  const authDate = Number(params.get('auth_date'));
  if (!Number.isInteger(authDate) || authDate <= 0) return { ok: false, reason: 'NO_AUTH_DATE' };
  if (authDate > nowSec + FUTURE_SKEW_SEC || nowSec - authDate > maxAgeSec) return { ok: false, reason: 'EXPIRED' };
  let raw: unknown;
  try {
    raw = JSON.parse(params.get('user') ?? '');
  } catch {
    return { ok: false, reason: 'NO_USER' };
  }
  const u = raw as { id?: unknown; first_name?: unknown; last_name?: unknown; username?: unknown } | null;
  if (!u || (typeof u.id !== 'number' && typeof u.id !== 'string') || !/^\d{1,20}$/.test(String(u.id))) {
    return { ok: false, reason: 'NO_USER' };
  }
  return {
    ok: true,
    authDate,
    user: {
      id: String(u.id),
      firstName: typeof u.first_name === 'string' ? u.first_name.slice(0, 100) : '',
      lastName: typeof u.last_name === 'string' ? u.last_name.slice(0, 100) : null,
      username: typeof u.username === 'string' ? u.username.slice(0, 64) : null,
    },
  };
}

// ---------------------------------------------------------------------------
// Modullar
// ---------------------------------------------------------------------------
export type Perm = readonly [section: string, action: 'view' | 'create' | 'edit' | 'archive'];
export interface MiniModule {
  key: string;
  label: string;
  description: string;
  href: string;
  roles: readonly string[];
  /** Xodim modullari uchun bo'lim huquqi (STUDENT/PARENT uchun null) */
  perm: Perm | null;
}

const STAFF = ['ADMIN', 'MANAGER', 'RECEPTION', 'MARKETER', 'ACCOUNTANT', 'TEACHER'] as const;
const TEACHING = ['ADMIN', 'MANAGER', 'TEACHER'] as const;

/** Faqat HOZIR mavjud sahifalarga yo'naltiruvchi modullar (keyingi bosqichlarda kengayadi) */
export const MINI_MODULES: readonly MiniModule[] = [
  { key: 'portal', label: 'Mening darslarim', description: "Jadval, davomat, baholar, to'lov va balans", href: '/dashboard/student', roles: ['STUDENT'], perm: null },
  { key: 'homework', label: 'Vazifa va testlar', description: 'Uy vazifalari va onlayn testlar', href: '/dashboard/assignments', roles: ['STUDENT'], perm: null },
  { key: 'rewards', label: "Ball va sovg'alar", description: "Ball, tanga, nishonlar va sovg'alar do'koni", href: '/dashboard/rewards', roles: ['STUDENT'], perm: null },
  { key: 'library', label: 'Kutubxona', description: 'Kitoblarim, muddatlar va katalog', href: '/dashboard/library', roles: [...STAFF, 'STUDENT'], perm: null },
  { key: 'parent', label: 'Farzandlarim', description: "Davomat, baholar, to'lovlar va qarz", href: '/dashboard/parent', roles: ['PARENT'], perm: null },
  { key: 'tasks', label: 'Vazifalarim', description: 'Xodim vazifalari (Kanban)', href: '/dashboard/tasks', roles: STAFF, perm: null },
  { key: 'lessons', label: 'Darslar jadvali', description: 'Bugungi darslar va haftalik jadval', href: '/dashboard/schedule', roles: TEACHING, perm: ['groups', 'view'] },
  { key: 'groups', label: 'Guruhlar', description: "Guruhlar va o'quvchilar", href: '/dashboard/groups', roles: TEACHING, perm: ['groups', 'view'] },
  { key: 'attendance', label: 'Davomat va baholar', description: 'Davomat belgilash, baho qo\'yish', href: '/dashboard/attendance', roles: TEACHING, perm: ['attendance', 'view'] },
  { key: 'assignments', label: 'Uy vazifasi va testlar', description: "O'quvchilarga vazifa va test berish", href: '/dashboard/assignments', roles: TEACHING, perm: ['tests', 'view'] },
  { key: 'exams', label: 'Imtihon natijalari', description: "Ko'p mezonli imtihonlar", href: '/dashboard/exam-results', roles: TEACHING, perm: ['tests', 'view'] },
  { key: 'salary', label: 'Oylik', description: 'Oylik hisob-kitob', href: '/dashboard/salaries', roles: STAFF, perm: ['salaries', 'view'] },
  { key: 'kpi', label: 'KPI', description: "Ko'rsatkichlar va vazifa bajarilishi", href: '/dashboard/kpi', roles: STAFF, perm: ['kpi', 'view'] },
  { key: 'orders', label: "Direktor buyruqlari", description: "Buyruqlarni ko'rish va tasdiqlash", href: '/dashboard/orders', roles: STAFF, perm: ['orders', 'view'] },
  { key: 'help', label: 'Yordam', description: "Qo'llanma va savollar", href: '/dashboard/help', roles: [...STAFF, 'STUDENT', 'PARENT'], perm: null },
];
export const MODULE_KEYS: readonly string[] = MINI_MODULES.map((m) => m.key);

/** Rolga mos va markaz yashirmagan modullar; `allowed(perm)` xodim huquqini tekshiradi */
export function resolveModules(
  role: string,
  hidden: readonly string[],
  allowed: (perm: Perm) => boolean
): MiniModule[] {
  return MINI_MODULES.filter(
    (m) => m.roles.includes(role) && !hidden.includes(m.key) && (m.perm === null || allowed(m.perm))
  );
}

// ---------------------------------------------------------------------------
// Brending
// ---------------------------------------------------------------------------
export interface MiniAppConfig {
  appName: string | null;
  brandColor: string;
  logoUrl: string | null;
  welcomeText: string | null;
  hiddenModules: string[];
  contact: { phone: string | null; telegram: string | null; address: string | null; workHours: string | null };
}
export const DEFAULT_BRAND_COLOR = '#2563eb';

const clip = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  return t ? t.slice(0, max) : null;
};

/** Logo faqat https:// manzil bo'lishi mumkin (javascript:, data: va h.k. rad etiladi) */
export function safeLogoUrl(v: unknown): string | null {
  const s = clip(v, 500);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export const isHexColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);

/** Saqlangan/kelgan sozlamani xavfsiz, to'liq ko'rinishga keltiradi (noma'lum maydonlar tashlanadi) */
export function normalizeConfig(raw: unknown): MiniAppConfig {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const c = (r.contact && typeof r.contact === 'object' ? r.contact : {}) as Record<string, unknown>;
  const hidden = Array.isArray(r.hiddenModules)
    ? [...new Set(r.hiddenModules.filter((k): k is string => typeof k === 'string' && MODULE_KEYS.includes(k)))]
    : [];
  return {
    appName: clip(r.appName, 40),
    brandColor: isHexColor(r.brandColor) ? r.brandColor.toLowerCase() : DEFAULT_BRAND_COLOR,
    logoUrl: safeLogoUrl(r.logoUrl),
    welcomeText: clip(r.welcomeText, 300),
    hiddenModules: hidden,
    contact: {
      phone: clip(c.phone, 30),
      telegram: clip(c.telegram, 64),
      address: clip(c.address, 200),
      workHours: clip(c.workHours, 100),
    },
  };
}

/** Admin yuborgan sozlamani tekshiradi: noto'g'ri qiymat — xato (jimgina o'zgartirilmaydi) */
export function validateConfigInput(raw: unknown): { ok: true; value: MiniAppConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: "So'rov noto'g'ri" };
  const r = raw as Record<string, unknown>;
  if (r.brandColor !== undefined && r.brandColor !== null && r.brandColor !== '' && !isHexColor(r.brandColor)) {
    return { ok: false, error: "Rang #RRGGBB ko'rinishida bo'lsin" };
  }
  if (typeof r.logoUrl === 'string' && r.logoUrl.trim() && !safeLogoUrl(r.logoUrl)) {
    return { ok: false, error: 'Logo manzili https:// bilan boshlansin' };
  }
  if (Array.isArray(r.hiddenModules) && r.hiddenModules.some((k) => typeof k !== 'string' || !MODULE_KEYS.includes(k))) {
    return { ok: false, error: "Noma'lum modul" };
  }
  return { ok: true, value: normalizeConfig(raw) };
}

/** Rang ustidagi matn rangi (WCAG nisbiy yorqinlik bo'yicha) */
export function readableTextColor(hex: string): '#ffffff' | '#111827' {
  if (!isHexColor(hex)) return '#ffffff';
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.4 ? '#111827' : '#ffffff';
}

export const INITDATA_ERRORS: Record<string, string> = {
  EMPTY: "Telegram ma'lumoti yo'q. Ilovani Telegram ichida oching.",
  NO_HASH: "Telegram imzosi yo'q",
  BAD_HASH: "Telegram imzosi noto'g'ri",
  NO_AUTH_DATE: "Telegram vaqti noto'g'ri",
  EXPIRED: 'Sessiya eskirdi. Ilovani Telegramda qayta oching.',
  NO_USER: "Telegram foydalanuvchisi aniqlanmadi",
  NO_TOKEN: 'Bot sozlanmagan',
};
