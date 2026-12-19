/**
 * O'quvchi profili tablari: tartibi, nomlari, har birini ko'rish uchun kerakli huquq, hamda davomat,
 * baho va uy vazifasi bo'yicha umumiy hisob-kitoblar (DB'siz). Testlar: student-tabs.test.ts.
 */
import type { Action, Section } from './access-core.ts';

export const STUDENT_TABS = [
  'overview',
  'groups',
  'attendance',
  'grades',
  'homework',
  'exams',
  'online-tests',
  'payments',
  'discounts',
  'documents',
  'points',
  'library',
  'communications',
  'activity',
  'notes',
] as const;
export type StudentTab = (typeof STUDENT_TABS)[number];

export const STUDENT_TAB_LABELS: Record<StudentTab, string> = {
  overview: 'Umumiy',
  groups: 'Guruhlar',
  attendance: 'Davomat',
  grades: 'Baholar',
  homework: 'Uy vazifalari',
  exams: 'Imtihonlar',
  'online-tests': 'Onlayn testlar',
  payments: "To'lovlar va hisoblar",
  discounts: 'Chegirmalar',
  documents: 'Hujjatlar',
  points: 'Ballar va tangalar',
  library: 'Kutubxona',
  communications: 'Xabarlar',
  activity: 'Faoliyat tarixi',
  notes: 'Izohlar',
};

export type TabNeed = ReadonlyArray<readonly [Section, Action]>;

/** Tabni ko'rish uchun kamida bittasi yetarli bo'lgan huquqlar (server ham, UI ham shu jadvalni ishlatadi) */
export const TAB_NEEDS: Record<StudentTab, TabNeed> = {
  overview: [
    ['students', 'view'],
    ['finance', 'view'],
  ],
  groups: [
    ['students', 'view'],
    ['finance', 'view'],
  ],
  attendance: [['attendance', 'view']],
  grades: [['attendance', 'view']],
  homework: [
    ['attendance', 'view'],
    ['tests', 'view'],
  ],
  exams: [['students', 'view']],
  'online-tests': [['tests', 'view']],
  payments: [['finance', 'view']],
  discounts: [['finance', 'view']],
  documents: [['students', 'view']],
  points: [['students', 'view']],
  library: [['students', 'view']],
  communications: [['messages', 'view']],
  activity: [['audit', 'view']],
  notes: [['students', 'view']],
};

/** Ma'lumoti alohida so'rov bilan (`/api/students/[id]/tabs/[tab]`) yuklanadigan tablar */
export const LAZY_TABS = ['attendance', 'grades', 'homework', 'online-tests', 'communications', 'activity'] as const;
export type LazyTab = (typeof LAZY_TABS)[number];
export const isLazyTab = (v: unknown): v is LazyTab => typeof v === 'string' && (LAZY_TABS as readonly string[]).includes(v);

/** Hali tayyor bo'lmagan bo'limlar: soxta ma'lumot ko'rsatilmaydi, halol izoh turadi */
export const PLACEHOLDER_TABS: Partial<Record<StudentTab, { title: string; text: string }>> = {
  exams: {
    title: 'Imtihonlar',
    text: "Imtihonlar moduli keyingi bosqichda qo'shiladi. Hozircha o'quvchining onlayn test natijalari «Onlayn testlar» bo'limida.",
  },
  points: {
    title: 'Ballar va tangalar',
    text: "Ballar, tangalar va yutuqlar tizimi keyingi bosqichda qo'shiladi.",
  },
  library: {
    title: 'Kutubxona',
    text: "Kutubxona moduli (kitob berish va qaytarish) keyingi bosqichda qo'shiladi.",
  },
};

/** Foydalanuvchi ko'ra oladigan tablar (tartib saqlanadi) */
export function visibleTabs(can: (section: Section, action: Action) => boolean): StudentTab[] {
  return STUDENT_TABS.filter((tab) => TAB_NEEDS[tab].some(([section, action]) => can(section, action)));
}

// ---------------------------------------------------------------------------
// Hisob-kitoblar
// ---------------------------------------------------------------------------

export type AttendanceStatusValue = 'PRESENT' | 'ABSENT' | 'LATE';
export type HomeworkGradeValue = 'EXCELLENT' | 'GOOD' | 'UNSATISFACTORY';

export interface LessonRecord {
  status: AttendanceStatusValue;
  score: number | null;
  homeworkGrade: HomeworkGradeValue | null;
  groupId: string;
  groupName: string;
}

export const round1 = (n: number) => Math.round(n * 10) / 10;

/** O'rtacha (bir xonali kasr); qiymat bo'lmasa null */
export function averageOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return round1(values.reduce((sum, v) => sum + v, 0) / values.length);
}

/** Qatnashish foizi: kelgan va kechikkan darslar qatnashgan hisoblanadi; dars bo'lmasa null */
export function attendanceRate(present: number, late: number, total: number): number | null {
  return total > 0 ? Math.round(((present + late) / total) * 100) : null;
}

export interface GroupAttendance {
  groupId: string;
  groupName: string;
  total: number;
  present: number;
  absent: number;
  late: number;
  rate: number | null;
}

export function summarizeAttendance(rows: readonly LessonRecord[]) {
  const groups = new Map<string, Omit<GroupAttendance, 'rate'>>();
  let present = 0;
  let absent = 0;
  let late = 0;
  for (const r of rows) {
    let g = groups.get(r.groupId);
    if (!g) {
      g = { groupId: r.groupId, groupName: r.groupName, total: 0, present: 0, absent: 0, late: 0 };
      groups.set(r.groupId, g);
    }
    g.total += 1;
    if (r.status === 'PRESENT') {
      present += 1;
      g.present += 1;
    } else if (r.status === 'LATE') {
      late += 1;
      g.late += 1;
    } else {
      absent += 1;
      g.absent += 1;
    }
  }
  const byGroup: GroupAttendance[] = [...groups.values()]
    .sort((a, b) => b.total - a.total || a.groupName.localeCompare(b.groupName, 'uz'))
    .map((g) => ({ ...g, rate: attendanceRate(g.present, g.late, g.total) }));
  return { total: rows.length, present, absent, late, rate: attendanceRate(present, late, rows.length), byGroup };
}

export interface GroupScores {
  groupId: string;
  groupName: string;
  count: number;
  average: number;
}

/** Dars baholari (1–10): faqat bahosi qo'yilgan darslar hisobga olinadi */
export function summarizeScores(rows: readonly LessonRecord[]) {
  const groups = new Map<string, { groupId: string; groupName: string; scores: number[] }>();
  const all: number[] = [];
  for (const r of rows) {
    if (r.score === null) continue;
    all.push(r.score);
    let g = groups.get(r.groupId);
    if (!g) {
      g = { groupId: r.groupId, groupName: r.groupName, scores: [] };
      groups.set(r.groupId, g);
    }
    g.scores.push(r.score);
  }
  const byGroup: GroupScores[] = [...groups.values()]
    .map((g) => ({ groupId: g.groupId, groupName: g.groupName, count: g.scores.length, average: averageOf(g.scores) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.groupName.localeCompare(b.groupName, 'uz'));
  return { count: all.length, average: averageOf(all), byGroup };
}

/** Darsdagi uy vazifasi baholari soni (A'lo / Yaxshi / Qoniqarsiz) */
export function summarizeHomeworkGrades(rows: ReadonlyArray<Pick<LessonRecord, 'homeworkGrade'>>) {
  const out = { total: 0, EXCELLENT: 0, GOOD: 0, UNSATISFACTORY: 0 };
  for (const r of rows) {
    if (!r.homeworkGrade) continue;
    out.total += 1;
    out[r.homeworkGrade] += 1;
  }
  return out;
}

/** To'g'ri javoblar foizi (butun son); jami 0 bo'lsa null */
export function percentOf(correct: number | null | undefined, total: number | null | undefined): number | null {
  if (!total || total <= 0 || correct === null || correct === undefined) return null;
  return Math.round((correct / total) * 100);
}
