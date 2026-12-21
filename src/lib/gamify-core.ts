/**
 * Phase 14 — o'yinlashtirish (sof mantiq, DB va `@/` yo'q): ball → tanga almashtirish, reyting,
 * nishonlar, sovg'a validatsiyasi va so'rov holatlari. Barcha pul-o'xshash qiymatlar butun son.
 */

export const DEFAULT_POINTS_PER_COIN = 10;
export const MAX_POINTS_PER_ENTRY = 10_000;

export interface GamificationConfig {
  /** Nechta ball = 1 tanga */
  pointsPerCoin: number;
}

export function normalizeGamification(raw: unknown): GamificationConfig {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const n = Number(r.pointsPerCoin);
  return { pointsPerCoin: Number.isInteger(n) && n >= 1 && n <= 10_000 ? n : DEFAULT_POINTS_PER_COIN };
}

export function validateGamificationInput(raw: unknown): { ok: true; value: GamificationConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: "So'rov noto'g'ri" };
  const n = Number((raw as Record<string, unknown>).pointsPerCoin);
  if (!Number.isInteger(n) || n < 1 || n > 10_000) return { ok: false, error: "Almashtirish kursi 1 dan 10000 gacha butun son bo'lsin" };
  return { ok: true, value: { pointsPerCoin: n } };
}

/** `coins` tanga uchun kerakli ball (butun) */
export const pointsCost = (coins: number, rate: number): number => coins * rate;
/** Berilgan ballga olish mumkin bo'lgan tanga (butun, qoldiq ball qoladi) */
export const coinsFromPoints = (points: number, rate: number): number => (rate > 0 ? Math.floor(Math.max(0, points) / rate) : 0);

export const POINT_REASONS = ['MANUAL', 'ATTENDANCE', 'HOMEWORK', 'EXAM', 'BADGE', 'ADJUST'] as const;
export const POINT_REASON_LABELS: Record<string, string> = {
  MANUAL: "Qo'lda berildi", ATTENDANCE: 'Davomat', HOMEWORK: 'Uy vazifasi', EXAM: 'Imtihon', BADGE: 'Nishon',
  ADJUST: 'Tuzatish', CONVERSION: 'Tangaga almashtirildi',
};
export const COIN_KIND_LABELS: Record<string, string> = {
  CONVERT: 'Balldan almashtirildi', REWARD_SPEND: "Sovg'aga sarflandi", REFUND: 'Qaytarildi', ADJUST: 'Tuzatish',
};

export function parsePointsInput(
  raw: Record<string, unknown>,
  opts: { allowNegative: boolean }
): { ok: true; amount: number; reason: string; note: string | null } | { ok: false; error: string } {
  const amount = Number(raw.amount);
  if (!Number.isInteger(amount) || amount === 0) return { ok: false, error: "Ball butun son bo'lsin (0 emas)" };
  if (Math.abs(amount) > MAX_POINTS_PER_ENTRY) return { ok: false, error: `Bir yozuvda ball ${MAX_POINTS_PER_ENTRY} dan oshmasin` };
  if (amount < 0 && !opts.allowNegative) return { ok: false, error: "Ballni ayirish huquqi yo'q" };
  const reason = typeof raw.reason === 'string' && (POINT_REASONS as readonly string[]).includes(raw.reason) ? raw.reason : amount < 0 ? 'ADJUST' : 'MANUAL';
  const note = typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim().slice(0, 300) : null;
  return { ok: true, amount, reason, note };
}

// ---------------------------------------------------------------------------
// Reyting
// ---------------------------------------------------------------------------
export function rankRows<T extends { points: number }>(rows: T[]): (T & { rank: number })[] {
  const sorted = [...rows].sort((a, b) => b.points - a.points);
  let prev: number | null = null;
  let rank = 0;
  return sorted.map((r, i) => {
    if (prev === null || r.points !== prev) rank = i + 1;
    prev = r.points;
    return { ...r, rank };
  });
}

/** O'quvchilarga reytingda to'liq ism ko'rsatilmaydi: "Ali V." */
export function maskName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '—';
  const first = parts[0];
  return parts.length === 1 ? first : `${first} ${parts[1][0]?.toUpperCase() ?? ''}.`;
}

export type Period = 'week' | 'month' | 'all';
export const isPeriod = (v: unknown): v is Period => v === 'week' || v === 'month' || v === 'all';
/** Davr boshlanish kuni (YYYY-MM-DD, Toshkent); 'all' → null. Hafta dushanbadan boshlanadi. */
export function periodStartYmd(period: Period, todayYmd: string): string | null {
  if (period === 'all') return null;
  if (period === 'month') return `${todayYmd.slice(0, 7)}-01`;
  const d = new Date(`${todayYmd}T00:00:00Z`);
  const wd = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  d.setUTCDate(d.getUTCDate() - (wd - 1));
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Nishonlar
// ---------------------------------------------------------------------------
export interface BadgeDefLite { id: string; metric: string; threshold: number; isActive: boolean }
/** Avtomatik nishonlar: jami to'plangan ball chegaradan oshgan va hali berilmagan */
export function badgesToAward(defs: BadgeDefLite[], earnedPoints: number, ownedIds: Iterable<string>): string[] {
  const owned = new Set(ownedIds);
  return defs
    .filter((d) => d.isActive && d.metric === 'POINTS_EARNED' && d.threshold > 0 && earnedPoints >= d.threshold && !owned.has(d.id))
    .map((d) => d.id);
}

export function parseBadgeInput(raw: Record<string, unknown>): { ok: true; value: { name: string; description: string | null; icon: string; metric: 'MANUAL' | 'POINTS_EARNED'; threshold: number } } | { ok: false; error: string } {
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 60) : '';
  if (!name) return { ok: false, error: 'Nishon nomini kiriting' };
  const metric = raw.metric === 'POINTS_EARNED' ? 'POINTS_EARNED' : 'MANUAL';
  const threshold = raw.threshold === undefined || raw.threshold === null || raw.threshold === '' ? 0 : Number(raw.threshold);
  if (!Number.isInteger(threshold) || threshold < 0 || threshold > 10_000_000) return { ok: false, error: "Chegara musbat butun son bo'lsin" };
  if (metric === 'POINTS_EARNED' && threshold < 1) return { ok: false, error: 'Avtomatik nishon uchun ball chegarasini kiriting' };
  const icon = typeof raw.icon === 'string' && raw.icon.trim() ? [...raw.icon.trim()].slice(0, 4).join('') : '🏅';
  const description = typeof raw.description === 'string' && raw.description.trim() ? raw.description.trim().slice(0, 200) : null;
  return { ok: true, value: { name, description, icon, metric, threshold: metric === 'MANUAL' ? 0 : threshold } };
}

// ---------------------------------------------------------------------------
// Sovg'alar
// ---------------------------------------------------------------------------
export interface ItemInput {
  name: string; description: string | null; coinPrice: number; stock: number; categoryId: string | null; branchIds: string[]; isActive: boolean;
}
export function parseItemInput(raw: Record<string, unknown>, opts: { partial?: boolean } = {}): { ok: true; value: Partial<ItemInput> } | { ok: false; error: string } {
  const out: Partial<ItemInput> = {};
  if (!opts.partial || raw.name !== undefined) {
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 100) : '';
    if (!name) return { ok: false, error: "Sovg'a nomini kiriting" };
    out.name = name;
  }
  if (raw.description !== undefined) out.description = typeof raw.description === 'string' && raw.description.trim() ? raw.description.trim().slice(0, 500) : null;
  if (!opts.partial || raw.coinPrice !== undefined) {
    const p = Number(raw.coinPrice);
    if (!Number.isInteger(p) || p < 1 || p > 1_000_000) return { ok: false, error: "Narx (tanga) 1 dan katta butun son bo'lsin" };
    out.coinPrice = p;
  }
  if (!opts.partial || raw.stock !== undefined) {
    const st = Number(raw.stock ?? 0);
    if (!Number.isInteger(st) || st < 0 || st > 1_000_000) return { ok: false, error: "Miqdor 0 yoki musbat butun son bo'lsin" };
    out.stock = st;
  }
  if (raw.categoryId !== undefined) out.categoryId = typeof raw.categoryId === 'string' && raw.categoryId ? raw.categoryId.slice(0, 64) : null;
  if (raw.branchIds !== undefined) {
    if (!Array.isArray(raw.branchIds)) return { ok: false, error: "Filiallar ro'yxati noto'g'ri" };
    out.branchIds = [...new Set(raw.branchIds.filter((x): x is string => typeof x === 'string' && x.length > 0).map((x) => x.slice(0, 64)))].slice(0, 50);
  }
  if (raw.isActive !== undefined) out.isActive = raw.isActive === true;
  return { ok: true, value: out };
}

/** Bo'sh `branchIds` = hamma filialda mavjud */
export function availableForBranch(branchIds: readonly string[], studentBranchId: string | null): boolean {
  return branchIds.length === 0 || (!!studentBranchId && branchIds.includes(studentBranchId));
}

export const REDEMPTION_STATUSES = ['PENDING', 'APPROVED', 'DELIVERED', 'REJECTED', 'CANCELLED'] as const;
export type RedemptionStatus = (typeof REDEMPTION_STATUSES)[number];
export type RedemptionAction = 'approve' | 'deliver' | 'reject' | 'cancel';
export const REDEMPTION_LABELS: Record<string, string> = {
  PENDING: 'Kutilmoqda', APPROVED: 'Tasdiqlandi', DELIVERED: 'Topshirildi', REJECTED: 'Rad etildi', CANCELLED: 'Bekor qilindi',
};

/** Qaysi amal qaysi holatdan mumkin va natija. Rad etish/bekor qilish tangani qaytaradi (refund). */
export const REDEMPTION_FLOW: Record<RedemptionAction, { from: RedemptionStatus[]; to: RedemptionStatus; refund: boolean }> = {
  approve: { from: ['PENDING'], to: 'APPROVED', refund: false },
  deliver: { from: ['APPROVED'], to: 'DELIVERED', refund: false },
  reject: { from: ['PENDING', 'APPROVED'], to: 'REJECTED', refund: true },
  cancel: { from: ['PENDING', 'APPROVED'], to: 'CANCELLED', refund: true },
};
/** O'quvchi faqat o'zining kutilayotgan so'rovini bekor qila oladi */
export function canStudentCancel(status: string): boolean {
  return status === 'PENDING';
}
