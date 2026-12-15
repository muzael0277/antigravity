// Platforma egasi (PLATFORM_ADMINS) boshqaruvi uchun sof funksiyalar (bazaga murojaat yo'q).

/** O'chirishga qo'yilgan markaz necha kundan keyin butunlay o'chirilishi mumkin */
export const DELETE_WAIT_DAYS = 30;
/** Shuncha kun hech kim kirmagan markaz "faol emas" hisoblanadi */
export const INACTIVE_DAYS = 30;
/** lastSeenAt har so'rovda emas, shuncha daqiqada bir yangilanadi */
export const SEEN_THROTTLE_MIN = 10;

const DAY = 24 * 60 * 60 * 1000;

export type CenterStatus = 'ACTIVE' | 'BLOCKED' | 'DELETE_PENDING' | 'DELETE_READY';

export interface CenterControlFields {
  blockedAt: Date | null;
  deleteAfter: Date | null;
}

export function centerStatus(c: CenterControlFields, now: Date = new Date()): CenterStatus {
  if (c.deleteAfter) return c.deleteAfter <= now ? 'DELETE_READY' : 'DELETE_PENDING';
  if (c.blockedAt) return 'BLOCKED';
  return 'ACTIVE';
}

/** Markaz ishlay oladimi (bloklanmagan va o'chirishga qo'yilmagan) */
export function centerIsOpen(c: CenterControlFields): boolean {
  return !c.blockedAt && !c.deleteAfter;
}

export function deleteDateFrom(now: Date = new Date(), days = DELETE_WAIT_DAYS): Date {
  return new Date(now.getTime() + days * DAY);
}

/** Oxirgi faollikdan beri o'tgan to'liq kunlar (faollik bo'lmasa null) */
export function daysSince(last: Date | null | undefined, now: Date = new Date()): number | null {
  if (!last) return null;
  return Math.max(0, Math.floor((now.getTime() - last.getTime()) / DAY));
}

/** Bir nechta manbadan eng so'nggi sana */
export function latestDate(...dates: (Date | null | undefined)[]): Date | null {
  let best: Date | null = null;
  for (const d of dates) if (d && (!best || d > best)) best = d;
  return best;
}

export function isInactive(last: Date | null, createdAt: Date, now: Date = new Date(), days = INACTIVE_DAYS): boolean {
  const d = daysSince(last ?? createdAt, now);
  return d !== null && d >= days;
}

export function shouldTouchSeen(lastSeenAt: Date | null | undefined, now: Date = new Date()): boolean {
  return !lastSeenAt || now.getTime() - lastSeenAt.getTime() >= SEEN_THROTTLE_MIN * 60 * 1000;
}

/** Butunlay o'chirishda tasdiq: markaz slug'i aynan yozilishi kerak */
export function purgeConfirmed(slug: string, typed: unknown): boolean {
  return typeof typed === 'string' && typed.trim().toLowerCase() === slug.toLowerCase();
}

export const BLOCKED_LOGIN_MESSAGE =
  "O'quv markazingiz platformada vaqtincha to'xtatilgan. Platforma administratori bilan bog'laning.";
