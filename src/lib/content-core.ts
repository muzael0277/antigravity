/**
 * AI chat (post yaratish) uchun sof yordamchilar: serverda ham, testda ham ishlaydi.
 */

export const CONTENT_KINDS = ['TELEGRAM', 'INSTAGRAM_POST', 'INSTAGRAM_STORY'] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];

export const KIND_LABELS: Record<ContentKind, string> = {
  TELEGRAM: 'Telegram kanal',
  INSTAGRAM_POST: 'Instagram post',
  INSTAGRAM_STORY: 'Instagram story',
};

export const POST_STATUSES = ['DRAFT', 'SCHEDULED', 'PUBLISHING', 'PUBLISHED', 'FAILED'] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

/** Faqat admin va marketing AI chat'dan foydalanadi */
export function canUseAiChat(role: string | null | undefined): boolean {
  return role === 'ADMIN' || role === 'MARKETER';
}

export function isContentKind(value: unknown): value is ContentKind {
  return typeof value === 'string' && (CONTENT_KINDS as readonly string[]).includes(value);
}

/** Instagram rasm talab qiladi (video/Reels hozircha yo'q) */
export function kindNeedsImage(kind: ContentKind): boolean {
  return kind !== 'TELEGRAM';
}

/** Telegram xabar matni 4096, rasm captioni 1024, Instagram caption 2200 belgi */
export function clampPostText(kind: ContentKind, text: string): string {
  // Telegram rasm captioni 1024 belgi; Instagram caption 2200 belgi
  const max = kind === 'TELEGRAM' ? 1024 : 2200;
  return text.trim().slice(0, max);
}

/** Post joylash mumkin bo'lgan holatlar */
export function isPublishable(status: string): boolean {
  return status === 'DRAFT' || status === 'SCHEDULED' || status === 'FAILED';
}

/** Tahrirlash / o'chirish: nashr qilingan yoki ketayotgan postga tegmaymiz */
export function isEditable(status: string): boolean {
  return status === 'DRAFT' || status === 'SCHEDULED' || status === 'FAILED';
}

/**
 * "YYYY-MM-DDTHH:mm" (Toshkent vaqti, +05:00) → Date. Noto'g'ri yoki o'tgan vaqt bo'lsa null.
 */
export function parseScheduleInput(value: unknown, now: Date = new Date()): Date | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(`${value}:00+05:00`);
  if (Number.isNaN(date.getTime())) return null;
  if (date.getTime() <= now.getTime()) return null;
  return date;
}

/** Berilgan sana (YYYY-MM-DD) ichidagi hafta: dushanbadan yakshanbagacha */
export function weekRange(dateString: string): { from: string; to: string; days: string[] } {
  const [y, m, d] = dateString.split('-').map(Number);
  const base = new Date(Date.UTC(y, m - 1, d));
  const dow = (base.getUTCDay() + 6) % 7; // dushanba = 0
  const monday = new Date(base.getTime() - dow * 86400000);
  const days = Array.from({ length: 7 }, (_, i) =>
    new Date(monday.getTime() + i * 86400000).toISOString().slice(0, 10)
  );
  return { from: days[0], to: days[6], days };
}
