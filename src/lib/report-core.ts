/**
 * Phase 10 — Hisobotlar markazi: sof (bazasiz) qism. `node --test` da ishlaydi.
 * Hisobotlar ro'yxati, ruxsatlar, filtrlar tahlili, ustun turlari va qator limiti.
 */
import { resolveRange, type DateRange } from './analytics-core.ts';

export type ReportGroup = 'sales' | 'students' | 'education' | 'finance' | 'comms' | 'staff';
export const REPORT_GROUP_LABELS: Record<ReportGroup, string> = {
  sales: 'Savdo',
  students: "O'quvchilar",
  education: "Ta'lim",
  finance: 'Moliya',
  comms: 'Aloqa',
  staff: 'Xodimlar',
};

export type ReportFilterKey = 'range' | 'branch' | 'course' | 'group' | 'teacher' | 'manager';
export type ColType = 'text' | 'int' | 'money' | 'date' | 'datetime' | 'percent';
export interface ReportColumn {
  key: string;
  label: string;
  type: ColType;
}
export type Cell = string | number | null;
export type ReportRow = Record<string, Cell>;

export interface ReportDef {
  key: string;
  label: string;
  group: ReportGroup;
  description: string;
  /** Ko'rish uchun kerakli huquq (bo'lim, amal) */
  perm: readonly [string, string];
  filters: readonly ReportFilterKey[];
}

const D = (
  key: string,
  label: string,
  group: ReportGroup,
  description: string,
  perm: readonly [string, string],
  filters: readonly ReportFilterKey[]
): ReportDef => ({ key, label, group, description, perm, filters });

export const REPORTS: readonly ReportDef[] = [
  D('new-leads', "Yangi lidlar", 'sales', "Tanlangan davrda tushgan lidlar ro'yxati.", ['leads', 'view'], ['range', 'branch', 'manager']),
  D('lead-sources', 'Lid manbalari', 'sales', "Davrdagi lidlar manba bo'yicha: soni, o'quvchi bo'lgani, konversiya.", ['leads', 'view'], ['range', 'branch', 'manager']),
  D('lead-conversions', 'Lid konversiyasi', 'sales', "Davrda o'quvchiga aylangan lidlar.", ['leads', 'view'], ['range', 'branch', 'manager']),
  D('lost-leads', "Yo'qotilgan lidlar", 'sales', "Rad etilgan lidlar va sabablari.", ['leads', 'view'], ['range', 'branch', 'manager']),
  D('leads-by-manager', "Menejerlar bo'yicha lidlar", 'sales', "Mas'ul xodim kesimida: lid, o'quvchi, yo'qotilgan, konversiya.", ['leads', 'view'], ['range', 'branch']),
  D('student-status', "O'quvchilar holati", 'students', "Hozirgi o'quvchilar va ularning holati (snapshot).", ['students', 'view'], ['branch', 'course', 'group', 'teacher']),
  D('departed-students', 'Ketgan o\'quvchilar', 'students', "Davrda holati o'zgargan (bitirgan/arxivlangan) o'quvchilar.", ['students', 'view'], ['range', 'branch']),
  D('frozen-students', 'Muzlatilgan o\'quvchilar', 'students', "Hozir guruhda muzlatilgan o'quvchilar (snapshot).", ['students', 'view'], ['branch', 'course', 'group', 'teacher']),
  D('trial-lessons', 'Sinov darslari', 'students', "Davrdagi sinov darslari va natijalari.", ['leads', 'view'], ['range', 'branch', 'course', 'group', 'teacher', 'manager']),
  D('attendance', 'Davomat', 'education', "O'quvchi kesimida davomat: keldi, kelmadi, kechikdi, foiz.", ['attendance', 'view'], ['range', 'branch', 'course', 'group', 'teacher']),
  D('academic-performance', "O'zlashtirish", 'education', "Davomat belgilarida ball va uy vazifasi baholari bo'yicha o'rtacha.", ['attendance', 'view'], ['range', 'branch', 'course', 'group', 'teacher']),
  D('teacher-workload', "O'qituvchi yuklamasi", 'education', "O'qituvchi kesimida guruhlar, o'quvchilar va o'tilgan darslar.", ['groups', 'view'], ['range', 'branch', 'course', 'teacher']),
  D('group-occupancy', 'Guruh bandligi', 'education', "Guruhlar to'liqligi: sig'im, o'quvchilar, bo'sh joy (snapshot).", ['groups', 'view'], ['branch', 'course', 'teacher']),
  D('payments', "To'lovlar", 'finance', "Davrdagi to'lovlar (bekor qilinganlarsiz).", ['finance', 'view'], ['range', 'branch', 'group']),
  D('charges', 'Hisoblangan to\'lovlar', 'finance', "Davrdagi faol hisob-kitoblar (charge).", ['finance', 'view'], ['range', 'group']),
  D('expenses', 'Xarajatlar', 'finance', "Davrdagi xarajatlar.", ['finance', 'view'], ['range', 'branch']),
  D('discounts', 'Chegirmalar', 'finance', "Davrda berilgan chegirmalar (naqd pul emas).", ['finance', 'view'], ['range', 'branch', 'group']),
  D('refunds', 'Qaytarishlar', 'finance', "Davrdagi to'lov qaytarishlari.", ['finance', 'view'], ['range', 'branch']),
  D('salaries', 'Oyliklar', 'finance', "Tanlangan oyning vedomosti: hisoblangan, to'langan, qoldiq.", ['salaries', 'view'], ['range']),
  D('debt-aging', 'Qarz yoshi', 'finance', "Qarzdorlar va qarz muddati (hozirgi holat).", ['debtors', 'view'], ['group', 'teacher']),
  D('sms-history', 'SMS tarixi', 'comms', "Davrda yuborilgan SMS xabarlar.", ['messages', 'view'], ['range']),
  D('telegram-history', 'Telegram yetkazish tarixi', 'comms', "Davrdagi Telegram xabarlari va yetkazilish holati.", ['messages', 'view'], ['range']),
  D('employee-activity', 'Xodimlar faolligi', 'staff', "Faollik tarixidagi amallar (kirishlardan tashqari).", ['audit', 'view'], ['range']),
  D('login-history', 'Kirishlar tarixi', 'staff', "Tizimga kirishlar.", ['audit', 'view'], ['range']),
];

/** Hisobotlar markazi faqat xodimlar uchun (o'qituvchi/portal rollari o'z sahifalarida qoladi) */
export const REPORT_ROLES = ['ADMIN', 'MANAGER', 'RECEPTION', 'MARKETER', 'ACCOUNTANT'] as const;
export const roleHasReports = (role: string): boolean => (REPORT_ROLES as readonly string[]).includes(role);

export const REPORT_BY_KEY = new Map(REPORTS.map((r) => [r.key, r]));
export const isReportKey = (k: unknown): k is string => typeof k === 'string' && REPORT_BY_KEY.has(k);

/** Foydalanuvchi ko'ra oladigan hisobotlar. `has(section, action)` — huquq tekshiruvi */
export function visibleReports(has: (section: string, action: string) => boolean): ReportDef[] {
  return REPORTS.filter((r) => has(r.perm[0], r.perm[1]));
}

/** Bir hisobot jadvali uchun qatorlar soni chegarasi (xotira va fayl hajmini cheklaydi) */
export const MAX_ROWS = 5000;
export function capRows<T>(rows: T[], max = MAX_ROWS): { rows: T[]; total: number; truncated: boolean } {
  return { rows: rows.length > max ? rows.slice(0, max) : rows, total: rows.length, truncated: rows.length > max };
}

export interface ReportFilters {
  range: DateRange;
  preset: string;
  branchId: string | null;
  courseId: string | null;
  groupId: string | null;
  teacherId: string | null;
  managerId: string | null;
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export type ParseResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** So'rov parametrlarini filtrga aylantiradi. Hisobot qo'llamaydigan filtrlar e'tiborsiz qoldiriladi. */
export function parseReportFilters(
  def: ReportDef,
  get: (name: string) => string | null,
  today: string
): ParseResult<ReportFilters> {
  const r = resolveRange({ preset: get('preset'), from: get('from'), to: get('to') }, today);
  if (!r.ok) return r;
  const out: ReportFilters = {
    range: r.data.range,
    preset: r.data.preset,
    branchId: null,
    courseId: null,
    groupId: null,
    teacherId: null,
    managerId: null,
  };
  const pick = (param: string, key: ReportFilterKey, label: string): ParseResult<string | null> => {
    if (!def.filters.includes(key)) return { ok: true, data: null };
    const v = get(param);
    if (!v) return { ok: true, data: null };
    if (!ID_RE.test(v)) return { ok: false, error: `${label} noto'g'ri` };
    return { ok: true, data: v };
  };
  const b = pick('branchId', 'branch', 'Filial');
  if (!b.ok) return b;
  const c = pick('courseId', 'course', 'Kurs');
  if (!c.ok) return c;
  const g = pick('groupId', 'group', 'Guruh');
  if (!g.ok) return g;
  const t = pick('teacherId', 'teacher', "O'qituvchi");
  if (!t.ok) return t;
  const m = pick('managerId', 'manager', 'Menejer');
  if (!m.ok) return m;
  out.branchId = b.data;
  out.courseId = c.data;
  out.groupId = g.data;
  out.teacherId = t.data;
  out.managerId = m.data;
  return { ok: true, data: out };
}

/** Jadval ko'rinishidagi matn (UI va chop etish uchun) */
export function formatCell(type: ColType, v: Cell): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'number') {
    if (type === 'money') return `${v.toLocaleString('ru-RU').replace(/\u00a0/g, ' ')} so'm`;
    if (type === 'percent') return `${v}%`;
    return v.toLocaleString('ru-RU').replace(/\u00a0/g, ' ');
  }
  return String(v);
}

/** Excel qatorlari: ustun yorliqlari kalit bo'ladi; sonlar son bo'lib qoladi */
export function toSheetRows(columns: ReportColumn[], rows: ReportRow[]): Record<string, string | number | null>[] {
  return rows.map((r) => {
    const o: Record<string, string | number | null> = {};
    for (const c of columns) o[c.label] = r[c.key] ?? null;
    return o;
  });
}

/** Fayl nomi uchun xavfsiz qism */
export function safeFileName(label: string, range: DateRange | null): string {
  const base = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${base || 'hisobot'}${range ? `_${range.from}_${range.to}` : ''}.xlsx`;
}

/** Salaries hisobotida oy davr oxiridan olinadi */
export const monthOfRange = (range: DateRange): string => range.to.slice(0, 7);

export const REPORT_UZ_STATUS: Record<string, string> = {
  NEW: 'Yangi',
  CONTACTED: "Bog'lanildi",
  TRIAL: 'Sinov',
  ENROLLED: "O'quvchi bo'ldi",
  LOST: "Yo'qotildi",
  ACTIVE: "O'qiydi",
  GRADUATED: 'Bitirgan',
  ARCHIVED: 'Arxivlangan',
};
