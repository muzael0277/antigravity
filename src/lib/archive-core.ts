/**
 * Markaziy arxiv (Phase 17) — sof funksiyalar (bazaga murojaat yo'q).
 *
 * Ikki xil arxiv bor:
 *  - "bayroq": yozuv o'chirilmaydi, faqat arxiv holatida (o'quvchi, guruh, xodim, lid, rol, vazifa) — tiklash holatni qaytaradi;
 *  - "nusxa": qattiq o'chirilgan oddiy yozuv (kurs, filial, SMS shablon) — o'chirishdan oldin nusxasi saqlanadi, tiklash shu id bilan qayta yaratadi.
 * Moliyaviy yozuvlar (to'lov, qaytarish, hisob) arxivga tushmaydi: ular bekor qilish/qaytarish orqali, auditli yuritiladi.
 */

export const FLAG_TYPES = ['STUDENT', 'GROUP', 'EMPLOYEE', 'LEAD', 'ROLE', 'TASK'] as const;
export const SNAPSHOT_TYPES = ['COURSE', 'BRANCH', 'MESSAGE_TEMPLATE'] as const;
export const ARCHIVE_TYPES = [...FLAG_TYPES, ...SNAPSHOT_TYPES] as const;
export type FlagType = (typeof FLAG_TYPES)[number];
export type SnapshotType = (typeof SNAPSHOT_TYPES)[number];
export type ArchiveType = (typeof ARCHIVE_TYPES)[number];

export const ARCHIVE_LABELS: Record<ArchiveType, string> = {
  STUDENT: "O'quvchilar",
  GROUP: 'Guruhlar',
  EMPLOYEE: 'Xodimlar',
  LEAD: 'Lidlar',
  ROLE: 'Rollar',
  TASK: 'Vazifalar',
  COURSE: 'Kurslar',
  BRANCH: 'Filiallar',
  MESSAGE_TEMPLATE: 'SMS shablonlar',
};

export const isArchiveType = (v: unknown): v is ArchiveType => typeof v === 'string' && (ARCHIVE_TYPES as readonly string[]).includes(v);
export const isSnapshotType = (v: unknown): v is SnapshotType => typeof v === 'string' && (SNAPSHOT_TYPES as readonly string[]).includes(v);

/** Nusxaga olinadigan maydonlar (oq ro'yxat): hech qachon markaz id'si yoki parol emas */
export const SNAPSHOT_FIELDS: Record<SnapshotType, readonly string[]> = {
  COURSE: ['id', 'name', 'description', 'monthlyFee', 'durationMonths', 'pricingType', 'lessonPrice', 'packagePrice', 'packageLessons', 'billingCycle', 'cycleLength', 'billingDay', 'branchId', 'createdAt'],
  BRANCH: ['id', 'name', 'address', 'phone', 'createdAt'],
  MESSAGE_TEMPLATE: ['id', 'name', 'text', 'createdById', 'createdAt'],
};
const DATE_FIELDS: Record<SnapshotType, readonly string[]> = { COURSE: ['createdAt'], BRANCH: ['createdAt'], MESSAGE_TEMPLATE: ['createdAt'] };

/** Yozuvdan JSON-xavfsiz nusxa (faqat oq ro'yxatdagi maydonlar; sana — ISO matn) */
export function pickSnapshot(type: SnapshotType, rec: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of SNAPSHOT_FIELDS[type]) {
    const v = rec[k];
    if (v === undefined) continue;
    out[k] = v instanceof Date ? v.toISOString() : v;
  }
  return out;
}

/** Nusxadan qayta yaratish ma'lumoti: faqat oq ro'yxat, sanalar Date */
export function reviveSnapshot(type: SnapshotType, snap: unknown): Record<string, unknown> | null {
  if (!snap || typeof snap !== 'object' || Array.isArray(snap)) return null;
  const src = snap as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of SNAPSHOT_FIELDS[type]) {
    if (src[k] === undefined) continue;
    if (DATE_FIELDS[type].includes(k)) {
      const d = new Date(String(src[k]));
      if (!Number.isNaN(d.getTime())) out[k] = d;
    } else out[k] = src[k];
  }
  return typeof out.id === 'string' && typeof out.name === 'string' ? out : null;
}

/** Nusxadagi qaysi maydon boshqa yozuvga havola (tiklashda mavjudligi tekshiriladi) */
export const SNAPSHOT_REFS: Record<SnapshotType, readonly string[]> = { COURSE: ['branchId'], BRANCH: [], MESSAGE_TEMPLATE: [] };

// ---------------------------------------------------------------------------
// Sabablar katalogi
// ---------------------------------------------------------------------------

export const REASON_KINDS = ['DEPARTURE', 'GROUP_REMOVAL'] as const;
export type ReasonKind = (typeof REASON_KINDS)[number];
export const isReasonKind = (v: unknown): v is ReasonKind => typeof v === 'string' && (REASON_KINDS as readonly string[]).includes(v);
export const REASON_LABELS: Record<ReasonKind, string> = { DEPARTURE: "O'quvchi ketish sabablari", GROUP_REMOVAL: 'Guruhdan chiqarish sabablari' };

export const DEFAULT_REASONS: Record<ReasonKind, readonly string[]> = {
  DEPARTURE: ["Narx qimmat", "Ko'chib ketdi", 'Vaqt mos kelmadi', 'Boshqa markazga o\'tdi', 'Maqsadiga erishdi', "Sog'lig'i tufayli"],
  GROUP_REMOVAL: ['Boshqa guruhga o\'tkazildi', "To'lamadi", 'Intizomni buzdi', "Ko'chib ketdi", "O'z xohishi bilan"],
};

export const MAX_REASON_LEN = 80;
export function validateReasonName(v: unknown): { ok: true; name: string } | { ok: false; error: string } {
  const name = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (name.length < 2) return { ok: false, error: "Sabab nomi kamida 2 belgi bo'lsin" };
  if (name.length > MAX_REASON_LEN) return { ok: false, error: `Sabab nomi ${MAX_REASON_LEN} belgidan oshmasin` };
  return { ok: true, name };
}

// ---------------------------------------------------------------------------
// Xotira (saqlash) ko'rsatkichi
// ---------------------------------------------------------------------------

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}
