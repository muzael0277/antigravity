/**
 * EXXO CRM SaaS tariflari (o'quv markazlari platformaga to'laydigan oylik obuna).
 * Sof funksiyalar: bazaga tegmaydi, testlari `plans.test.ts` da.
 *
 * Narx va cheklovlar shu faylda. Narxni Vercel'da o'zgartirish mumkin:
 * PLAN_PRICE_STANDARD, PLAN_PRICE_PREMIUM (so'm, oyiga). TRIAL_DAYS — yangi markaz sinov muddati.
 */

export const PLAN_KEYS = ['FREE', 'STANDARD', 'PREMIUM'] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];
export const PAID_PLANS = ['STANDARD', 'PREMIUM'] as const;
export type PaidPlanKey = (typeof PAID_PLANS)[number];

/** Tarifga bog'liq imkoniyatlar */
export const FEATURES = {
  telegramBot: 'Markaz Telegram boti (xabarnomalar)',
  aiAgent: 'AI agent: Telegram bot, Instagram, Facebook',
  aiAllChats: 'AI agent: guruhlar va shaxsiy chatlar (Telegram Business)',
  sms: 'SMS xabarlar (Eskiz)',
  aiContent: 'AI chat: post va rasm yaratish',
  exams: 'Onlayn testlar',
  customRoles: 'Maxsus rollar va huquqlar',
  voiceAgent: "AI qo'ng'iroq markazi (tez orada)",
} as const;
export type Feature = keyof typeof FEATURES;

export type LimitKey = 'students' | 'staff' | 'branches' | 'groups';
export const LIMIT_LABELS: Record<LimitKey, string> = {
  students: "O'quvchilar",
  staff: 'Xodimlar',
  branches: 'Filiallar',
  groups: 'Guruhlar',
};

export interface PlanDef {
  key: PlanKey;
  name: string;
  /** So'm, oyiga */
  price: number;
  description: string;
  /** null = cheklovsiz */
  limits: Record<LimitKey, number | null>;
  features: Feature[];
}

type Env = Record<string, string | undefined>;

const BASE_FEATURES: Feature[] = ['telegramBot', 'exams'];

const DEFAULT_PRICES: Record<PaidPlanKey, number> = {
  STANDARD: 149_000,
  PREMIUM: 349_000,
};

export const DEFAULT_TRIAL_DAYS = 14;

/**
 * Tariflar yoqilganmi: PLANS_ENABLED=1 bo'lmaguncha hech bir markazga cheklov qo'yilmaydi
 * (hamma to'liq imkoniyatda), yangi markazlar ham tarifsiz ochiladi.
 */
export function plansEnabled(env: Env = process.env): boolean {
  // Tariflar egasi bilan kelishilgan (2026-12-15) — sukut bo'yicha yoqiq.
  // Favqulodda o'chirish: PLANS_ENABLED=0
  return String(env.PLANS_ENABLED ?? '').trim() !== '0';
}

function envInt(value: string | undefined, fallback: number, min = 0): number {
  const raw = String(value ?? '').replace(/\s/g, '');
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= min ? n : fallback;
}

export function planPrice(key: PlanKey, env: Env = process.env): number {
  if (key === 'FREE') return 0;
  return envInt(env[`PLAN_PRICE_${key}`], DEFAULT_PRICES[key], 1000);
}

export function trialDays(env: Env = process.env): number {
  return Math.min(envInt(env.TRIAL_DAYS, DEFAULT_TRIAL_DAYS), 90);
}

export function getPlans(env: Env = process.env): PlanDef[] {
  return [
    {
      key: 'FREE',
      name: 'Bepul',
      price: 0,
      description: "Kichik markaz yoki sinab ko'rish uchun",
      limits: { students: 30, staff: 3, branches: 1, groups: 5 },
      features: [...BASE_FEATURES],
    },
    {
      key: 'STANDARD',
      name: 'Standart',
      price: planPrice('STANDARD', env),
      description: "O'sib borayotgan markaz uchun",
      limits: { students: 300, staff: 20, branches: 3, groups: 40 },
      features: [...BASE_FEATURES, 'aiAgent', 'sms', 'customRoles'],
    },
    {
      key: 'PREMIUM',
      name: 'Premium',
      price: planPrice('PREMIUM', env),
      description: 'Cheklovsiz va barcha AI imkoniyatlar',
      limits: { students: null, staff: null, branches: null, groups: null },
      features: [...BASE_FEATURES, 'aiAgent', 'aiAllChats', 'sms', 'aiContent', 'customRoles', 'voiceAgent'],
    },
  ];
}

export function getPlan(key: PlanKey, env: Env = process.env): PlanDef {
  return getPlans(env).find((p) => p.key === key)!;
}

export function isPlanKey(value: unknown): value is PlanKey {
  return typeof value === 'string' && (PLAN_KEYS as readonly string[]).includes(value);
}

export function isPaidPlan(value: unknown): value is PaidPlanKey {
  return typeof value === 'string' && (PAID_PLANS as readonly string[]).includes(value);
}

export interface CenterPlanFields {
  plan: string | null;
  planExpiresAt: Date | null;
  trialEndsAt: Date | null;
}

export interface EffectivePlan {
  key: PlanKey;
  /** LEGACY: tariflardan oldin ochilgan markaz; TRIAL: sinov; PAID: to'langan; FREE: bepul */
  source: 'LEGACY' | 'TRIAL' | 'PAID' | 'FREE';
  /** Tarif yoki sinov tugaydigan vaqt (bo'lsa) */
  until: Date | null;
}

/**
 * Markazning hozir amal qiladigan tarifi.
 * - plan null: tariflar chiqishidan oldin ochilgan markaz, to'liq imkoniyat (Premium).
 * - Premium to'langan va muddati tugamagan bo'lsa, Premium.
 * - sinov muddati tugamagan bo'lsa, Premium.
 * - Standart to'langan va muddati tugamagan bo'lsa, Standart.
 * - aks holda Bepul.
 */
export function effectivePlan(center: CenterPlanFields, now: Date = new Date()): EffectivePlan {
  if (center.plan === null) return { key: 'PREMIUM', source: 'LEGACY', until: null };
  const paidActive =
    isPaidPlan(center.plan) && center.planExpiresAt !== null && center.planExpiresAt > now;
  const trialActive = center.trialEndsAt !== null && center.trialEndsAt > now;
  if (paidActive && center.plan === 'PREMIUM') {
    return { key: 'PREMIUM', source: 'PAID', until: center.planExpiresAt };
  }
  if (trialActive) return { key: 'PREMIUM', source: 'TRIAL', until: center.trialEndsAt };
  if (paidActive) return { key: center.plan as PlanKey, source: 'PAID', until: center.planExpiresAt };
  return { key: 'FREE', source: 'FREE', until: null };
}

export function hasFeature(key: PlanKey, feature: Feature, env: Env = process.env): boolean {
  return getPlan(key, env).features.includes(feature);
}

/** Cheklovdan oshadimi: hozirgi son + qo'shilayotgan > cheklov */
export function exceedsLimit(
  key: PlanKey,
  limit: LimitKey,
  current: number,
  adding = 1,
  env: Env = process.env
): boolean {
  const max = getPlan(key, env).limits[limit];
  return max !== null && current + adding > max;
}

/**
 * To'lov tasdiqlanganda yangi muddat: amaldagi shu tarif muddati tugamagan bo'lsa
 * o'sha sanadan, aks holda hozirdan uzaytiriladi. Oy = kalendar oyi (31-sana → oy oxiri).
 */
export function extendPlan(
  current: CenterPlanFields,
  plan: PaidPlanKey,
  months: number,
  now: Date = new Date()
): Date {
  const base =
    current.plan === plan && current.planExpiresAt && current.planExpiresAt > now
      ? new Date(current.planExpiresAt)
      : new Date(now);
  const day = base.getUTCDate();
  base.setUTCDate(1);
  base.setUTCMonth(base.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  base.setUTCDate(Math.min(day, lastDay));
  return base;
}

export const ALLOWED_MONTHS = [1, 3, 6, 12] as const;

export function isAllowedMonths(value: unknown): value is (typeof ALLOWED_MONTHS)[number] {
  return typeof value === 'number' && (ALLOWED_MONTHS as readonly number[]).includes(value);
}

/** Hisob summasi: 6 oyga 5%, 12 oyga 10% chegirma. Natija 1000 so'mga yaxlitlanadi. */
export function invoiceAmount(plan: PaidPlanKey, months: number, env: Env = process.env): number {
  const discount = months >= 12 ? 0.1 : months >= 6 ? 0.05 : 0;
  return Math.round((planPrice(plan, env) * months * (1 - discount)) / 1000) * 1000;
}

export function featureErrorMessage(planName: string, feature: Feature): string {
  return `«${FEATURES[feature]}» ${planName} tarifida yo'q. Sozlamalar → Tarif bo'limida tarifni oshiring.`;
}

export function limitErrorMessage(planName: string, limit: LimitKey, max: number): string {
  return `${planName} tarifida ${LIMIT_LABELS[limit].toLowerCase()} soni ${max} tadan oshmaydi. Sozlamalar → Tarif bo'limida tarifni oshiring.`;
}

/** Sozlamada 9 xonali (mahalliy) raqam yozilgan bo'lsa, 998 qo'shiladi. Foydalanuvchi raqami o'zgartirilmaydi. */
const fullUzNumber = (d: string) => (d.length === 9 ? `998${d}` : d);

/** Platforma egasi: PLATFORM_ADMINS da telefon yoki email (vergul bilan) */
export function isPlatformAdminContact(
  contact: { phone: string | null; email: string | null },
  env: Env = process.env
): boolean {
  const list = String(env.PLATFORM_ADMINS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (list.length === 0) return false;
  const digits = (s: string) => s.replace(/\D/g, '');
  const phone = contact.phone ? digits(contact.phone) : '';
  const email = contact.email?.trim().toLowerCase() || '';
  return list.some((entry) =>
    entry.includes('@') ? !!email && entry === email : !!phone && phone === fullUzNumber(digits(entry))
  );
}
