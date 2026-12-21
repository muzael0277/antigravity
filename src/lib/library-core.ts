// Kutubxona — sof qoidalar (Phase 15). Bazaga/tarmoqqa bog'liq emas.

export interface LibraryConfig { loanDays: number; maxLoansPerStudent: number }
export const DEFAULT_LIBRARY: LibraryConfig = { loanDays: 14, maxLoansPerStudent: 3 };

export function normalizeLibrary(raw: unknown): LibraryConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = Number(r.loanDays), m = Number(r.maxLoansPerStudent);
  return {
    loanDays: Number.isInteger(d) && d >= 1 && d <= 180 ? d : DEFAULT_LIBRARY.loanDays,
    maxLoansPerStudent: Number.isInteger(m) && m >= 1 && m <= 50 ? m : DEFAULT_LIBRARY.maxLoansPerStudent,
  };
}
export function validateLibraryInput(raw: unknown): { ok: true; value: LibraryConfig } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' ? raw : null) as Record<string, unknown> | null;
  if (!r) return { ok: false, error: "So'rov noto'g'ri" };
  const d = Number(r.loanDays), m = Number(r.maxLoansPerStudent);
  if (!Number.isInteger(d) || d < 1 || d > 180) return { ok: false, error: "Muddat 1–180 kun bo'lsin" };
  if (!Number.isInteger(m) || m < 1 || m > 50) return { ok: false, error: "Bir o'quvchiga 1–50 ta kitob" };
  return { ok: true, value: { loanDays: d, maxLoansPerStudent: m } };
}

/** ISBN: faqat raqamlar (va ISBN-10 oxirida X). Nazorat raqami tekshiriladi. Noto'g'ri bo'lsa null. */
export function normalizeIsbn(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{13}$/.test(s)) {
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += Number(s[i]) * (i % 2 === 0 ? 1 : 3);
    return (10 - (sum % 10)) % 10 === Number(s[12]) ? s : null;
  }
  if (/^\d{9}[\dX]$/.test(s)) {
    let sum = 0;
    for (let i = 0; i < 9; i++) sum += Number(s[i]) * (10 - i);
    sum += s[9] === 'X' ? 10 : Number(s[9]);
    return sum % 11 === 0 ? s : null;
  }
  return null;
}

export interface BookInput {
  title: string; author: string | null; isbn: string | null; categoryId: string | null;
  publisher: string | null; year: number | null; language: string | null; description: string | null; isActive: boolean;
}
const opt = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

export function parseBookInput(raw: Record<string, unknown>, opts: { partial?: boolean } = {}): { ok: true; value: Partial<BookInput> } | { ok: false; error: string } {
  const out: Partial<BookInput> = {};
  if (!opts.partial || raw.title !== undefined) {
    const title = opt(raw.title, 200);
    if (!title) return { ok: false, error: 'Kitob nomini kiriting' };
    out.title = title;
  }
  if (raw.author !== undefined) out.author = opt(raw.author, 200);
  if (raw.isbn !== undefined) {
    if (raw.isbn === null || (typeof raw.isbn === 'string' && !raw.isbn.trim())) out.isbn = null;
    else {
      const n = normalizeIsbn(raw.isbn);
      if (!n) return { ok: false, error: "ISBN noto'g'ri (ISBN-10 yoki ISBN-13, nazorat raqami bilan)" };
      out.isbn = n;
    }
  }
  if (raw.categoryId !== undefined) out.categoryId = typeof raw.categoryId === 'string' && raw.categoryId ? raw.categoryId : null;
  if (raw.publisher !== undefined) out.publisher = opt(raw.publisher, 120);
  if (raw.language !== undefined) out.language = opt(raw.language, 40);
  if (raw.description !== undefined) out.description = opt(raw.description, 1000);
  if (raw.year !== undefined) {
    if (raw.year === null || raw.year === '') out.year = null;
    else {
      const y = Number(raw.year);
      if (!Number.isInteger(y) || y < 1000 || y > 2100) return { ok: false, error: "Yil noto'g'ri" };
      out.year = y;
    }
  }
  if (raw.isActive !== undefined) out.isActive = raw.isActive === true;
  return { ok: true, value: out };
}

/** Nusxa kodi: KT-000123 (shtrix/QR matni; shaxsiy ma'lumot yo'q) */
export const formatCopyCode = (n: number): string => `KT-${String(n).padStart(6, '0')}`;
export function parseCopyCodeNumber(code: string): number | null {
  const m = /^KT-(\d{1,9})$/.exec(code.trim().toUpperCase());
  return m ? Number(m[1]) : null;
}
export const MAX_COPIES_PER_ADD = 50;
export function parseCopiesCount(raw: unknown): number | null {
  const n = raw === undefined ? 1 : Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= MAX_COPIES_PER_ADD ? n : null;
}

/** YYYY-MM-DD ga kun qo'shish (UTC aritmetikasi: soat zonasi ta'sir qilmaydi) */
export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
export function diffDaysYmd(fromYmd: string, toYmd: string): number {
  const f = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((f(toYmd) - f(fromYmd)) / 86_400_000);
}
export const isValidYmd = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** Muddat: berilgan bo'lmasa sozlamadagi kun; berilsa bugundan oldin bo'lmasin va 365 kundan oshmasin */
export function resolveDueDate(today: string, loanDays: number, requested: unknown): { ok: true; due: string } | { ok: false; error: string } {
  if (requested === undefined || requested === null || requested === '') return { ok: true, due: addDaysYmd(today, loanDays) };
  if (!isValidYmd(requested)) return { ok: false, error: "Qaytarish sanasi noto'g'ri" };
  if (requested < today) return { ok: false, error: "Qaytarish sanasi o'tib ketgan bo'lmasin" };
  if (diffDaysYmd(today, requested) > 365) return { ok: false, error: "Muddat 365 kundan oshmasin" };
  return { ok: true, due: requested };
}

export const MAX_RENEWALS = 2;

export type LoanState = 'RETURNED' | 'OVERDUE' | 'DUE_SOON' | 'ACTIVE';
export interface LoanLite { dueDate: string; returnedAt: Date | string | null }
export function loanState(l: LoanLite, today: string): LoanState {
  if (l.returnedAt) return 'RETURNED';
  if (l.dueDate < today) return 'OVERDUE';
  return diffDaysYmd(today, l.dueDate) <= 1 ? 'DUE_SOON' : 'ACTIVE';
}
export const daysOverdue = (l: LoanLite, today: string): number => (!l.returnedAt && l.dueDate < today ? diffDaysYmd(l.dueDate, today) : 0);

export const LOAN_STATE_LABELS: Record<LoanState, string> = {
  RETURNED: 'Qaytarilgan', OVERDUE: 'Muddati o‘tgan', DUE_SOON: 'Muddati yaqin', ACTIVE: 'Qo‘lida',
};

/** Eslatma kerakmi: muddatidan 1 kun oldin, muddat kuni va o'tgandan keyin; kuniga bir marta */
export function reminderKind(l: LoanLite & { lastReminderOn: string | null }, today: string): 'DUE_TOMORROW' | 'DUE_TODAY' | 'OVERDUE' | null {
  if (l.returnedAt || l.lastReminderOn === today) return null;
  const d = diffDaysYmd(today, l.dueDate);
  if (d === 1) return 'DUE_TOMORROW';
  if (d === 0) return 'DUE_TODAY';
  if (d < 0) return 'OVERDUE';
  return null;
}

export const COPY_STATUSES = ['AVAILABLE', 'LOANED', 'LOST', 'RETIRED'] as const;
export const COPY_STATUS_LABELS: Record<string, string> = { AVAILABLE: 'Joyida', LOANED: 'Berilgan', LOST: 'Yo‘qolgan', RETIRED: 'Hisobdan chiqarilgan' };
/** Qo'lda faqat shu holatlarga o'tkaziladi (LOANED faqat berish orqali) */
export const MANUAL_COPY_STATUSES = ['AVAILABLE', 'LOST', 'RETIRED'] as const;
export const canIssueCopy = (status: string): boolean => status === 'AVAILABLE';
