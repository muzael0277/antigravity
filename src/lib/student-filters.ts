/**
 * O'quvchilar ro'yxati filtrlari: har bir o'quvchi uchun FAKTLAR (holat, guruhlar, muzlatish,
 * chegirma, balans) bo'yicha qaysi filtrga kirishi bitta joyda hisoblanadi. Ro'yxat ham,
 * chiplardagi sonlar ham shu funksiyadan olinadi, shuning uchun ular hech qachon farq qilmaydi.
 * Testlar: student-filters.test.ts.
 */
import type { StudentStatusValue } from './student-profile.ts';

export const STUDENT_FILTERS = [
  'ALL',
  'STUDYING',
  'NO_GROUP',
  'TRIAL',
  'FROZEN',
  'DISCOUNTED',
  'DEBTORS',
  'GRADUATED',
  'ARCHIVED',
] as const;
export type StudentFilter = (typeof STUDENT_FILTERS)[number];

export const STUDENT_FILTER_LABELS: Record<StudentFilter, string> = {
  ALL: 'Hammasi',
  STUDYING: "Faol o'qiyotganlar",
  NO_GROUP: 'Guruhsiz',
  TRIAL: 'Sinov',
  FROZEN: 'Muzlatilgan',
  DISCOUNTED: 'Chegirmali',
  DEBTORS: 'Qarzdorlar',
  GRADUATED: 'Bitirganlar',
  ARCHIVED: 'Arxiv',
};

export const isStudentFilter = (v: unknown): v is StudentFilter =>
  typeof v === 'string' && (STUDENT_FILTERS as readonly string[]).includes(v);

export interface StudentFacts {
  status: StudentStatusValue;
  /** Hozir a'zo bo'lgan FAOL guruhlar soni */
  activeGroups: number;
  /** Shulardan bugun muzlatilganlari (bekor qilinmagan, sana oralig'ida) */
  frozenGroups: number;
  /** Bugun amalda bo'lgan shaxsiy narx yoki chegirma bor */
  hasDiscount: boolean;
  /** So'm; manfiy = qarz. null = ko'ra olmaydi (moliya huquqi yo'q) */
  balance: number | null;
}

/**
 * - Hammasi: arxivdagilardan tashqari hamma (qidiruv paytida arxiv ham qidiriladi: `includeArchived`).
 * - Faol o'qiyotgan: holati "O'qiyapti" va kamida bitta muzlatilmagan faol guruhi bor.
 * - Guruhsiz: holati "O'qiyapti" yoki "Sinov" va faol guruhi yo'q.
 * - Muzlatilgan: bugun kamida bitta guruhda muzlatilgan.
 * - Chegirmali: amaldagi shaxsiy narx yoki chegirma bor.
 * - Qarzdorlar: balans manfiy. Arxivdagi o'quvchi ham qarzdor bo'lib qolishi mumkin, shuning uchun
 *   arxivdagilar ham kiradi: qarz holatdan qat'i nazar qarz.
 */
export function matchesFilter(
  filter: StudentFilter,
  s: StudentFacts,
  opts: { includeArchived?: boolean } = {}
): boolean {
  switch (filter) {
    case 'ALL':
      return s.status !== 'ARCHIVED' || Boolean(opts.includeArchived);
    case 'STUDYING':
      return s.status === 'ACTIVE' && s.activeGroups > 0 && s.frozenGroups < s.activeGroups;
    case 'NO_GROUP':
      return (s.status === 'ACTIVE' || s.status === 'TRIAL') && s.activeGroups === 0;
    case 'TRIAL':
      return s.status === 'TRIAL';
    case 'FROZEN':
      return s.status !== 'ARCHIVED' && s.frozenGroups > 0;
    case 'DISCOUNTED':
      return s.status !== 'ARCHIVED' && s.hasDiscount;
    case 'DEBTORS':
      return s.balance !== null && s.balance < 0;
    case 'GRADUATED':
      return s.status === 'GRADUATED';
    case 'ARCHIVED':
      return s.status === 'ARCHIVED';
    default:
      return false;
  }
}

export function countByFilter(rows: readonly StudentFacts[]): Record<StudentFilter, number> {
  const counts = Object.fromEntries(STUDENT_FILTERS.map((f) => [f, 0])) as Record<StudentFilter, number>;
  for (const r of rows) {
    for (const f of STUDENT_FILTERS) if (matchesFilter(f, r)) counts[f] += 1;
  }
  return counts;
}

// ---------------------------------------------------------------------------
// Qidiruv va tartiblash
// ---------------------------------------------------------------------------

export interface SearchableStudent {
  fullName: string;
  phone: string | null;
  phone2?: string | null;
  email?: string | null;
  studentCode: string | null;
  tags?: readonly string[];
}

const digitsOf = (s: string) => s.replace(/\D+/g, '');

/**
 * Ism, telefon (raqamlar bo'yicha, "+998" yoki "90 123" kabi yozuvlar ham), o'quvchi ID'si, email
 * yoki teg bo'yicha. Bo'sh so'rov hammasiga mos keladi. Bir nechta so'z: har biri topilishi kerak.
 */
export function matchesQuery(s: SearchableStudent, query: string): boolean {
  const q = query.replace(/\s+/g, ' ').trim().toLocaleLowerCase('uz');
  if (!q) return true;
  const hay = [s.fullName, s.studentCode ?? '', s.email ?? '', ...(s.tags ?? [])].join(' ').toLocaleLowerCase('uz');
  // Telefonlar alohida tekshiriladi: ikki raqam chegarasida tasodifiy mos kelish bo'lmasin
  const phones = [digitsOf(s.phone ?? ''), digitsOf(s.phone2 ?? '')].filter(Boolean);
  const inPhones = (digits: string) => digits.length >= 3 && phones.some((p) => p.includes(digits));

  // Butun so'rov telefonga o'xshasa ("+998 90 123 45 67"), bo'shliqlar e'tiborga olinmaydi
  if (/^[\d\s+()-]+$/.test(q) && inPhones(digitsOf(q))) return true;

  return q.split(' ').every((word) => {
    if (hay.includes(word)) return true;
    // Faqat raqamli so'z telefon bo'yicha qidiriladi (kamida 3 ta raqam)
    return /^[\d+()-]+$/.test(word) && inPhones(digitsOf(word));
  });
}

export const STUDENT_SORTS = ['NEW', 'NAME', 'DEBT'] as const;
export type StudentSort = (typeof STUDENT_SORTS)[number];
export const isStudentSort = (v: unknown): v is StudentSort =>
  typeof v === 'string' && (STUDENT_SORTS as readonly string[]).includes(v);

export interface SortableStudent {
  fullName: string;
  createdAt: string | Date;
  balance: number | null;
}

/** Yangidan eskiga (standart), ism bo'yicha yoki qarz miqdori bo'yicha (eng katta qarz birinchi) */
export function compareStudents(sort: StudentSort): (a: SortableStudent, b: SortableStudent) => number {
  const byName = (a: SortableStudent, b: SortableStudent) => a.fullName.localeCompare(b.fullName, 'uz');
  if (sort === 'NAME') return byName;
  if (sort === 'DEBT') {
    return (a, b) => (a.balance ?? 0) - (b.balance ?? 0) || byName(a, b);
  }
  return (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || byName(a, b);
}

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

export function paginate<T>(rows: readonly T[], pageRaw: unknown, pageSizeRaw: unknown): Page<T> {
  const size = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(Number(pageSizeRaw)) || DEFAULT_PAGE_SIZE));
  const totalPages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(totalPages, Math.max(1, Math.floor(Number(pageRaw)) || 1));
  return { items: rows.slice((page - 1) * size, page * size), page, pageSize: size, total: rows.length, totalPages };
}
