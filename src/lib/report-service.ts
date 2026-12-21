import { prisma } from './prisma';
import { tashkentYmd } from './billing';
import { getPayroll } from './salary-service';
import { listDebtorsCrm } from './debt-collection-service';
import { AGING_BUCKETS } from './debt-aging';
import { TRIAL_STATUS_LABELS } from './trial-core';
import { attendanceCounts, pct, rangeToUtc, type DateRange } from './analytics-core';
import {
  REPORT_UZ_STATUS,
  monthOfRange,
  type Cell,
  type ReportColumn,
  type ReportFilters,
  type ReportRow,
} from './report-core';

/**
 * Phase 10 — Hisobotlar markazi servisi. Faqat O'QIYDI (jadval, hisob, yozuv yo'q).
 * Markaz doim sessiyadan; filial/kurs/guruh/o'qituvchi/menejer id'lari chaqiruvchi tomonidan
 * markazga tegishliligi tekshirilgan bo'ladi (route.ts), shunga qaramay har so'rovda `centerId` bilan cheklanadi.
 */

export interface Summary {
  label: string;
  value: number | string;
  type: 'int' | 'money' | 'percent' | 'text';
}
export interface ReportResult {
  columns: ReportColumn[];
  rows: ReportRow[];
  summary: Summary[];
}

const col = (key: string, label: string, type: ReportColumn['type'] = 'text'): ReportColumn => ({ key, label, type });
const sum = (rows: ReportRow[], key: string) => rows.reduce((s, r) => s + (typeof r[key] === 'number' ? (r[key] as number) : 0), 0);
const ymd = (d: Date | null | undefined): string | null => (d ? tashkentYmd(d) : null);
const dt = (d: Date | null | undefined): string | null => {
  if (!d) return null;
  const t = new Date(d.getTime() + 5 * 3600_000).toISOString();
  return `${t.slice(0, 10)} ${t.slice(11, 16)}`;
};
const cnt = (rows: unknown[]): Summary => ({ label: 'Qatorlar soni', value: rows.length, type: 'int' });

type Producer = (centerId: string, f: ReportFilters, today: string) => Promise<ReportResult>;

/** Guruh filtrlari (filial, kurs, o'qituvchi, guruh) bo'yicha guruh sharti */
function groupWhere(centerId: string, f: ReportFilters) {
  return {
    centerId,
    ...(f.branchId ? { branchId: f.branchId } : {}),
    ...(f.courseId ? { courseId: f.courseId } : {}),
    ...(f.teacherId ? { teacherId: f.teacherId } : {}),
    ...(f.groupId ? { id: f.groupId } : {}),
  };
}

async function studentIdsInGroups(centerId: string, f: ReportFilters): Promise<string[] | null> {
  if (!f.courseId && !f.teacherId && !f.groupId) return null;
  const links = await prisma.groupStudent.findMany({
    where: { centerId, group: groupWhere(centerId, { ...f, branchId: null }) },
    select: { studentId: true },
  });
  return [...new Set(links.map((l) => l.studentId))];
}

// ---------------------------------------------------------------------------
// Savdo
// ---------------------------------------------------------------------------

async function leadMaps(centerId: string) {
  const [sources, reasons, users] = await Promise.all([
    prisma.leadSourceDef.findMany({ where: { centerId }, select: { id: true, name: true } }),
    prisma.leadLostReason.findMany({ where: { centerId }, select: { id: true, name: true } }),
    prisma.user.findMany({ where: { centerId }, select: { id: true, fullName: true } }),
  ]);
  return {
    source: new Map(sources.map((s) => [s.id, s.name])),
    reason: new Map(reasons.map((s) => [s.id, s.name])),
    user: new Map(users.map((s) => [s.id, s.fullName])),
  };
}

async function loadLeadRows(centerId: string, f: ReportFilters, extra: Record<string, unknown> = {}, byConverted = false) {
  const { start, end } = rangeToUtc(f.range);
  const [leads, maps] = await Promise.all([
    prisma.lead.findMany({
      where: {
        centerId,
        archivedAt: null,
        ...(f.branchId ? { branchId: f.branchId } : {}),
        ...(f.managerId ? { responsibleId: f.managerId } : {}),
        ...(byConverted ? { convertedAt: { gte: start, lt: end } } : { createdAt: { gte: start, lt: end } }),
        ...extra,
      },
      orderBy: byConverted ? { convertedAt: 'desc' } : { createdAt: 'desc' },
      take: 20000,
    }),
    leadMaps(centerId),
  ]);
  const srcName = (l: (typeof leads)[number]) => (l.sourceId ? maps.source.get(l.sourceId) : null) ?? l.source;
  return { leads, maps, srcName };
}

const leadColumns = [
  col('date', 'Sana', 'date'),
  col('name', 'Ism'),
  col('phone', 'Telefon'),
  col('course', 'Kurs'),
  col('source', 'Manba'),
  col('status', 'Holat'),
  col('manager', "Mas'ul"),
];

const newLeads: Producer = async (centerId, f) => {
  const { leads, maps, srcName } = await loadLeadRows(centerId, f);
  const rows: ReportRow[] = leads.map((l) => ({
    date: ymd(l.createdAt),
    name: l.fullName,
    phone: l.phone,
    course: l.courseName,
    source: srcName(l),
    status: REPORT_UZ_STATUS[l.status] ?? l.status,
    manager: l.responsibleId ? (maps.user.get(l.responsibleId) ?? null) : null,
  }));
  return { columns: leadColumns, rows, summary: [cnt(rows)] };
};

const leadSources: Producer = async (centerId, f) => {
  const { leads, srcName } = await loadLeadRows(centerId, f);
  const by = new Map<string, { total: number; enrolled: number; lost: number }>();
  for (const l of leads) {
    const k = srcName(l);
    const e = by.get(k) ?? { total: 0, enrolled: 0, lost: 0 };
    e.total++;
    if (l.status === 'ENROLLED') e.enrolled++;
    if (l.status === 'LOST') e.lost++;
    by.set(k, e);
  }
  const rows: ReportRow[] = [...by.entries()]
    .sort((a, b) => b[1].total - a[1].total)
    .map(([source, e]) => ({ source, total: e.total, enrolled: e.enrolled, lost: e.lost, rate: pct(e.enrolled, e.total) }));
  return {
    columns: [col('source', 'Manba'), col('total', 'Lidlar', 'int'), col('enrolled', "O'quvchi bo'ldi", 'int'), col('lost', "Yo'qotildi", 'int'), col('rate', 'Konversiya', 'percent')],
    rows,
    summary: [
      { label: 'Jami lidlar', value: leads.length, type: 'int' },
      { label: "O'quvchi bo'ldi", value: leads.filter((l) => l.status === 'ENROLLED').length, type: 'int' },
    ],
  };
};

const leadConversions: Producer = async (centerId, f) => {
  const { leads, maps, srcName } = await loadLeadRows(centerId, f, { convertedStudentId: { not: null } }, true);
  const rows: ReportRow[] = leads.map((l) => ({
    date: ymd(l.convertedAt),
    name: l.fullName,
    phone: l.phone,
    course: l.courseName,
    source: srcName(l),
    status: REPORT_UZ_STATUS[l.status] ?? l.status,
    manager: l.responsibleId ? (maps.user.get(l.responsibleId) ?? null) : null,
    days: l.convertedAt ? Math.max(0, Math.round((l.convertedAt.getTime() - l.createdAt.getTime()) / 86_400_000)) : null,
  }));
  return {
    columns: [...leadColumns.map((c) => (c.key === 'date' ? col('date', "O'quvchi bo'lgan sana", 'date') : c)), col('days', 'Necha kunda', 'int')],
    rows,
    summary: [cnt(rows)],
  };
};

const lostLeads: Producer = async (centerId, f) => {
  const { leads, maps, srcName } = await loadLeadRows(centerId, f, { status: 'LOST' });
  const rows: ReportRow[] = leads.map((l) => ({
    date: ymd(l.createdAt),
    name: l.fullName,
    phone: l.phone,
    course: l.courseName,
    source: srcName(l),
    reason: (l.lostReasonId ? maps.reason.get(l.lostReasonId) : null) ?? null,
    note: l.lostNote,
    manager: l.responsibleId ? (maps.user.get(l.responsibleId) ?? null) : null,
  }));
  return {
    columns: [col('date', 'Sana', 'date'), col('name', 'Ism'), col('phone', 'Telefon'), col('course', 'Kurs'), col('source', 'Manba'), col('reason', 'Sabab'), col('note', 'Izoh'), col('manager', "Mas'ul")],
    rows,
    summary: [cnt(rows)],
  };
};

const leadsByManager: Producer = async (centerId, f) => {
  const { leads, maps } = await loadLeadRows(centerId, { ...f, managerId: null });
  const by = new Map<string, { total: number; enrolled: number; lost: number }>();
  for (const l of leads) {
    const k = l.responsibleId ? (maps.user.get(l.responsibleId) ?? "Noma'lum") : "Mas'ulsiz";
    const e = by.get(k) ?? { total: 0, enrolled: 0, lost: 0 };
    e.total++;
    if (l.status === 'ENROLLED') e.enrolled++;
    if (l.status === 'LOST') e.lost++;
    by.set(k, e);
  }
  const rows: ReportRow[] = [...by.entries()]
    .sort((a, b) => b[1].total - a[1].total)
    .map(([manager, e]) => ({ manager, total: e.total, enrolled: e.enrolled, lost: e.lost, rate: pct(e.enrolled, e.total) }));
  return {
    columns: [col('manager', "Mas'ul"), col('total', 'Lidlar', 'int'), col('enrolled', "O'quvchi bo'ldi", 'int'), col('lost', "Yo'qotildi", 'int'), col('rate', 'Konversiya', 'percent')],
    rows,
    summary: [{ label: 'Jami lidlar', value: leads.length, type: 'int' }],
  };
};

// ---------------------------------------------------------------------------
// O'quvchilar
// ---------------------------------------------------------------------------

async function groupsOfStudents(centerId: string, ids: string[]) {
  const links = ids.length
    ? await prisma.groupStudent.findMany({
        where: { centerId, studentId: { in: ids } },
        select: { studentId: true, group: { select: { name: true } } },
      })
    : [];
  const m = new Map<string, string[]>();
  for (const l of links) m.set(l.studentId, [...(m.get(l.studentId) ?? []), l.group.name]);
  return m;
}

const studentStatus: Producer = async (centerId, f) => {
  const ids = await studentIdsInGroups(centerId, f);
  const students = await prisma.user.findMany({
    where: {
      centerId,
      role: 'STUDENT',
      ...(f.branchId ? { branchId: f.branchId } : {}),
      ...(ids ? { id: { in: ids } } : {}),
    },
    select: { id: true, fullName: true, studentCode: true, phone: true, studentStatus: true, isActive: true, registeredOn: true, createdAt: true },
    orderBy: { fullName: 'asc' },
    take: 20000,
  });
  const gm = await groupsOfStudents(centerId, students.map((s) => s.id));
  const rows: ReportRow[] = students.map((s) => ({
    code: s.studentCode,
    name: s.fullName,
    phone: s.phone,
    status: REPORT_UZ_STATUS[s.studentStatus] ?? s.studentStatus,
    active: s.isActive ? 'Ha' : "Yo'q",
    groups: (gm.get(s.id) ?? []).join(', ') || null,
    registered: s.registeredOn ?? ymd(s.createdAt),
  }));
  const byStatus = (st: string) => students.filter((s) => s.studentStatus === st).length;
  return {
    columns: [col('code', 'Kod'), col('name', 'Ism'), col('phone', 'Telefon'), col('status', 'Holat'), col('active', 'Faol'), col('groups', 'Guruhlar'), col('registered', "Ro'yxatdan o'tgan", 'date')],
    rows,
    summary: [cnt(rows), { label: "O'qiydi", value: byStatus('ACTIVE'), type: 'int' }, { label: 'Bitirgan', value: byStatus('GRADUATED'), type: 'int' }, { label: 'Arxiv', value: byStatus('ARCHIVED'), type: 'int' }],
  };
};

const departedStudents: Producer = async (centerId, f) => {
  const { start, end } = rangeToUtc(f.range);
  const students = await prisma.user.findMany({
    where: {
      centerId,
      role: 'STUDENT',
      studentStatus: { in: ['GRADUATED', 'ARCHIVED'] },
      statusChangedAt: { gte: start, lt: end },
      ...(f.branchId ? { branchId: f.branchId } : {}),
    },
    select: { studentCode: true, fullName: true, phone: true, studentStatus: true, statusChangedAt: true, statusReason: true },
    orderBy: { statusChangedAt: 'desc' },
    take: 20000,
  });
  const rows: ReportRow[] = students.map((s) => ({
    date: ymd(s.statusChangedAt),
    code: s.studentCode,
    name: s.fullName,
    phone: s.phone,
    status: REPORT_UZ_STATUS[s.studentStatus] ?? s.studentStatus,
    reason: s.statusReason,
  }));
  return {
    columns: [col('date', 'Sana', 'date'), col('code', 'Kod'), col('name', 'Ism'), col('phone', 'Telefon'), col('status', 'Holat'), col('reason', 'Sabab')],
    rows,
    summary: [cnt(rows)],
  };
};

const frozenStudents: Producer = async (centerId, f, today) => {
  const freezes = await prisma.groupFreeze.findMany({
    where: {
      centerId,
      cancelledAt: null,
      fromDate: { lte: today },
      toDate: { gte: today },
      group: groupWhere(centerId, f),
    },
    select: {
      fromDate: true,
      toDate: true,
      reason: true,
      student: { select: { fullName: true, studentCode: true, phone: true } },
      group: { select: { name: true } },
    },
    orderBy: { toDate: 'asc' },
    take: 20000,
  });
  const rows: ReportRow[] = freezes.map((z) => ({
    code: z.student.studentCode,
    name: z.student.fullName,
    phone: z.student.phone,
    group: z.group.name,
    from: z.fromDate,
    to: z.toDate,
    reason: z.reason,
  }));
  return {
    columns: [col('code', 'Kod'), col('name', 'Ism'), col('phone', 'Telefon'), col('group', 'Guruh'), col('from', 'Dan', 'date'), col('to', 'Gacha', 'date'), col('reason', 'Sabab')],
    rows,
    summary: [cnt(rows)],
  };
};

const TRIAL_UZ: Record<string, string> = TRIAL_STATUS_LABELS;

const trialLessons: Producer = async (centerId, f) => {
  const { start, end } = rangeToUtc(f.range);
  const trials = await prisma.trialLesson.findMany({
    where: {
      centerId,
      scheduledAt: { gte: start, lt: end },
      ...(f.branchId ? { branchId: f.branchId } : {}),
      ...(f.managerId ? { responsibleId: f.managerId } : {}),
      ...(f.groupId ? { groupId: f.groupId } : {}),
      ...(f.teacherId ? { teacherId: f.teacherId } : {}),
      ...(f.courseId ? { group: { courseId: f.courseId } } : {}),
    },
    select: {
      scheduledAt: true,
      status: true,
      resultNote: true,
      courseName: true,
      lead: { select: { fullName: true, phone: true } },
      group: { select: { name: true } },
      teacher: { select: { fullName: true } },
      responsible: { select: { fullName: true } },
    },
    orderBy: { scheduledAt: 'desc' },
    take: 20000,
  });
  const rows: ReportRow[] = trials.map((t) => ({
    date: dt(t.scheduledAt),
    name: t.lead.fullName,
    phone: t.lead.phone,
    course: t.courseName,
    group: t.group?.name ?? null,
    teacher: t.teacher?.fullName ?? null,
    manager: t.responsible?.fullName ?? null,
    status: TRIAL_UZ[t.status] ?? t.status,
    result: t.resultNote,
  }));
  return {
    columns: [col('date', 'Vaqt', 'datetime'), col('name', 'Lid'), col('phone', 'Telefon'), col('course', 'Kurs'), col('group', 'Guruh'), col('teacher', "O'qituvchi"), col('manager', "Mas'ul"), col('status', 'Holat'), col('result', 'Natija')],
    rows,
    summary: [cnt(rows)],
  };
};

// ---------------------------------------------------------------------------
// Ta'lim
// ---------------------------------------------------------------------------

async function loadAttendance(centerId: string, f: ReportFilters) {
  return prisma.attendance.findMany({
    where: {
      centerId,
      lesson: {
        lessonDate: { gte: f.range.from, lte: f.range.to },
        group: groupWhere(centerId, f),
      },
    },
    select: {
      status: true,
      excused: true,
      score: true,
      homeworkGrade: true,
      student: { select: { id: true, fullName: true, studentCode: true } },
    },
    take: 200000,
  });
}

const attendance: Producer = async (centerId, f) => {
  const marks = await loadAttendance(centerId, f);
  const by = new Map<string, { name: string; code: string | null; present: number; late: number; absent: number; excused: number; num: number; den: number }>();
  for (const m of marks) {
    const e = by.get(m.student.id) ?? { name: m.student.fullName, code: m.student.studentCode, present: 0, late: 0, absent: 0, excused: 0, num: 0, den: 0 };
    if (m.status === 'PRESENT') e.present++;
    else if (m.status === 'LATE') e.late++;
    else if (m.excused) e.excused++;
    else e.absent++;
    const c = attendanceCounts(m.status, m.excused);
    e.num += c.num;
    e.den += c.den;
    by.set(m.student.id, e);
  }
  const rows: ReportRow[] = [...by.values()]
    .sort((a, b) => b.absent - a.absent || a.name.localeCompare(b.name))
    .map((e) => ({ code: e.code, name: e.name, present: e.present, late: e.late, absent: e.absent, excused: e.excused, rate: pct(e.num, e.den) }));
  const num = [...by.values()].reduce((s, e) => s + e.num, 0);
  const den = [...by.values()].reduce((s, e) => s + e.den, 0);
  return {
    columns: [col('code', 'Kod'), col('name', 'Ism'), col('present', 'Keldi', 'int'), col('late', 'Kechikdi', 'int'), col('absent', 'Uzrsiz kelmadi', 'int'), col('excused', 'Uzrli', 'int'), col('rate', 'Davomat', 'percent')],
    rows,
    summary: [{ label: "O'quvchilar", value: rows.length, type: 'int' }, { label: 'Umumiy davomat', value: pct(num, den) ?? 0, type: 'percent' }],
  };
};

const GRADE_VAL: Record<string, number> = { EXCELLENT: 3, GOOD: 2, UNSATISFACTORY: 1 };

const academicPerformance: Producer = async (centerId, f) => {
  const marks = await loadAttendance(centerId, f);
  const by = new Map<string, { name: string; code: string | null; scores: number[]; grades: number[]; excellent: number; bad: number }>();
  for (const m of marks) {
    if (m.score === null && !m.homeworkGrade) continue;
    const e = by.get(m.student.id) ?? { name: m.student.fullName, code: m.student.studentCode, scores: [], grades: [], excellent: 0, bad: 0 };
    if (m.score !== null) e.scores.push(m.score);
    if (m.homeworkGrade) {
      e.grades.push(GRADE_VAL[m.homeworkGrade] ?? 0);
      if (m.homeworkGrade === 'EXCELLENT') e.excellent++;
      if (m.homeworkGrade === 'UNSATISFACTORY') e.bad++;
    }
    by.set(m.student.id, e);
  }
  const avg = (a: number[]) => (a.length ? Math.round((a.reduce((s, x) => s + x, 0) / a.length) * 10) / 10 : null);
  const rows: ReportRow[] = [...by.values()]
    .map((e) => ({ code: e.code, name: e.name, scored: e.scores.length, avgScore: avg(e.scores), hw: e.grades.length, excellent: e.excellent, bad: e.bad }))
    .sort((a, b) => (b.avgScore ?? -1) - (a.avgScore ?? -1));
  return {
    columns: [col('code', 'Kod'), col('name', 'Ism'), col('scored', 'Ball qo\'yilgan', 'int'), col('avgScore', "O'rtacha ball", 'int'), col('hw', 'Uy vazifasi baholari', 'int'), col('excellent', "A'lo", 'int'), col('bad', 'Qoniqarsiz', 'int')],
    rows,
    summary: [{ label: "Baholangan o'quvchilar", value: rows.length, type: 'int' }],
  };
};

const teacherWorkload: Producer = async (centerId, f) => {
  const groups = await prisma.group.findMany({
    where: { ...groupWhere(centerId, f), isActive: true },
    select: { id: true, teacherId: true, teacher: { select: { fullName: true } }, students: { select: { studentId: true } } },
  });
  const sessions = groups.length
    ? await prisma.lessonSession.groupBy({
        by: ['groupId'],
        where: { centerId, groupId: { in: groups.map((g) => g.id) }, lessonDate: { gte: f.range.from, lte: f.range.to } },
        _count: { _all: true },
      })
    : [];
  const lessonsBy = new Map(sessions.map((s) => [s.groupId, s._count._all]));
  const by = new Map<string, { name: string; groups: number; students: Set<string>; lessons: number }>();
  for (const g of groups) {
    const e = by.get(g.teacherId) ?? { name: g.teacher.fullName, groups: 0, students: new Set<string>(), lessons: 0 };
    e.groups++;
    g.students.forEach((s) => e.students.add(s.studentId));
    e.lessons += lessonsBy.get(g.id) ?? 0;
    by.set(g.teacherId, e);
  }
  const rows: ReportRow[] = [...by.values()]
    .sort((a, b) => b.lessons - a.lessons)
    .map((e) => ({ teacher: e.name, groups: e.groups, students: e.students.size, lessons: e.lessons }));
  return {
    columns: [col('teacher', "O'qituvchi"), col('groups', 'Faol guruhlar', 'int'), col('students', "O'quvchilar", 'int'), col('lessons', "O'tilgan darslar", 'int')],
    rows,
    summary: [{ label: "O'qituvchilar", value: rows.length, type: 'int' }, { label: "O'tilgan darslar", value: sum(rows, 'lessons'), type: 'int' }],
  };
};

const groupOccupancy: Producer = async (centerId, f) => {
  const groups = await prisma.group.findMany({
    where: { ...groupWhere(centerId, f), isActive: true },
    select: {
      name: true,
      capacity: true,
      course: { select: { name: true } },
      teacher: { select: { fullName: true } },
      room: { select: { name: true, capacity: true } },
      _count: { select: { students: true } },
    },
    orderBy: { name: 'asc' },
  });
  const rows: ReportRow[] = groups.map((g) => {
    const cap = g.capacity ?? g.room?.capacity ?? null;
    return {
      group: g.name,
      course: g.course.name,
      teacher: g.teacher.fullName,
      room: g.room?.name ?? null,
      capacity: cap,
      students: g._count.students,
      free: cap === null ? null : Math.max(0, cap - g._count.students),
      fill: cap ? pct(g._count.students, cap) : null,
    };
  });
  return {
    columns: [col('group', 'Guruh'), col('course', 'Kurs'), col('teacher', "O'qituvchi"), col('room', 'Xona'), col('capacity', "Sig'im", 'int'), col('students', "O'quvchilar", 'int'), col('free', "Bo'sh joy", 'int'), col('fill', "To'liqlik", 'percent')],
    rows,
    summary: [cnt(rows), { label: "Bo'sh joylar", value: sum(rows, 'free'), type: 'int' }],
  };
};

// ---------------------------------------------------------------------------
// Moliya
// ---------------------------------------------------------------------------

const METHOD_UZ: Record<string, string> = { CASH: 'Naqd', CARD: 'Karta', PAYME: 'Payme', CLICK: 'Click', TRANSFER: "O'tkazma", UZUM: 'Uzum', OTHER: 'Boshqa' };
const PURPOSE_UZ: Record<string, string> = { TUITION: "O'qish", REGISTRATION: "Ro'yxatdan o'tish", BOOKS: 'Kitoblar', EXAM: 'Imtihon', OTHER: 'Boshqa' };

function paymentWhere(centerId: string, f: ReportFilters) {
  const { start, end } = rangeToUtc(f.range);
  return {
    centerId,
    voidedAt: null,
    paidAt: { gte: start, lt: end },
    ...(f.branchId ? { branchId: f.branchId } : {}),
    ...(f.groupId ? { groupId: f.groupId } : {}),
  };
}
const paymentSelect = {
  paidAt: true,
  amount: true,
  discount: true,
  discountReason: true,
  method: true,
  methodLabel: true,
  purpose: true,
  forMonth: true,
  student: { select: { fullName: true, studentCode: true } },
  group: { select: { name: true } },
} as const;

const payments: Producer = async (centerId, f) => {
  const list = await prisma.payment.findMany({ where: { ...paymentWhere(centerId, f), voidedAt: null }, select: paymentSelect, orderBy: { paidAt: 'desc' }, take: 20000 });
  const rows: ReportRow[] = list.map((p) => ({
    date: dt(p.paidAt),
    code: p.student.studentCode,
    student: p.student.fullName,
    group: p.group?.name ?? null,
    purpose: PURPOSE_UZ[p.purpose] ?? p.purpose,
    forMonth: p.forMonth,
    method: p.methodLabel || METHOD_UZ[p.method] || p.method,
    amount: p.amount,
  }));
  return {
    columns: [col('date', 'Vaqt', 'datetime'), col('code', 'Kod'), col('student', "O'quvchi"), col('group', 'Guruh'), col('purpose', 'Maqsad'), col('forMonth', 'Oy'), col('method', 'Usul'), col('amount', 'Summa', 'money')],
    rows,
    summary: [cnt(rows), { label: "Jami to'lov", value: sum(rows, 'amount'), type: 'money' }],
  };
};

const charges: Producer = async (centerId, f) => {
  const { start, end } = rangeToUtc(f.range);
  const list = await prisma.charge.findMany({
    where: { centerId, status: 'ACTIVE', createdAt: { gte: start, lt: end }, ...(f.groupId ? { groupId: f.groupId } : {}) },
    select: {
      createdAt: true,
      kind: true,
      period: true,
      amount: true,
      student: { select: { fullName: true, studentCode: true } },
      group: { select: { name: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 20000,
  });
  const rows: ReportRow[] = list.map((c) => ({
    date: ymd(c.createdAt),
    code: c.student.studentCode,
    student: c.student.fullName,
    group: c.group?.name ?? null,
    kind: c.kind,
    period: c.period,
    amount: c.amount,
  }));
  return {
    columns: [col('date', 'Sana', 'date'), col('code', 'Kod'), col('student', "O'quvchi"), col('group', 'Guruh'), col('kind', 'Turi'), col('period', 'Davr'), col('amount', 'Summa', 'money')],
    rows,
    summary: [cnt(rows), { label: 'Jami hisoblangan', value: sum(rows, 'amount'), type: 'money' }],
  };
};

const CATEGORY_UZ: Record<string, string> = { SALARY: 'Oylik', RENT: 'Ijara', MARKETING: 'Marketing', OTHER: 'Boshqa' };

const expenses: Producer = async (centerId, f) => {
  const { start, end } = rangeToUtc(f.range);
  const list = await prisma.expense.findMany({
    where: { centerId, spentAt: { gte: start, lt: end }, ...(f.branchId ? { branchId: f.branchId } : {}) },
    select: { spentAt: true, title: true, category: true, amount: true, teacher: { select: { fullName: true } } },
    orderBy: { spentAt: 'desc' },
    take: 20000,
  });
  const rows: ReportRow[] = list.map((e) => ({
    date: ymd(e.spentAt),
    title: e.title,
    category: CATEGORY_UZ[e.category] ?? e.category,
    staff: e.teacher?.fullName ?? null,
    amount: e.amount,
  }));
  return {
    columns: [col('date', 'Sana', 'date'), col('title', 'Nomi'), col('category', 'Turi'), col('staff', 'Xodim'), col('amount', 'Summa', 'money')],
    rows,
    summary: [cnt(rows), { label: 'Jami xarajat', value: sum(rows, 'amount'), type: 'money' }],
  };
};

const discounts: Producer = async (centerId, f) => {
  const list = await prisma.payment.findMany({
    where: { ...paymentWhere(centerId, f), voidedAt: null, discount: { gt: 0 } },
    select: paymentSelect,
    orderBy: { paidAt: 'desc' },
    take: 20000,
  });
  const rows: ReportRow[] = list.map((p) => ({
    date: dt(p.paidAt),
    code: p.student.studentCode,
    student: p.student.fullName,
    group: p.group?.name ?? null,
    reason: p.discountReason,
    amount: p.amount,
    discount: p.discount,
  }));
  return {
    columns: [col('date', 'Vaqt', 'datetime'), col('code', 'Kod'), col('student', "O'quvchi"), col('group', 'Guruh'), col('reason', 'Sabab'), col('amount', "To'langan", 'money'), col('discount', 'Chegirma', 'money')],
    rows,
    summary: [cnt(rows), { label: 'Jami chegirma', value: sum(rows, 'discount'), type: 'money' }],
  };
};

const refunds: Producer = async (centerId, f) => {
  const { start, end } = rangeToUtc(f.range);
  const [list, legacy] = await Promise.all([
    prisma.paymentRefund.findMany({
      where: { centerId, createdAt: { gte: start, lt: end }, ...(f.branchId ? { payment: { branchId: f.branchId } } : {}) },
      select: {
        createdAt: true,
        amount: true,
        reason: true,
        method: true,
        methodLabel: true,
        payment: { select: { student: { select: { fullName: true, studentCode: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 20000,
    }),
    // Eski (PaymentRefund yozuvisiz) qaytarishlar: faqat to'lovning o'z maydonlarida
    prisma.payment.findMany({
      where: {
        centerId,
        voidedAt: null,
        refundedAmount: { gt: 0 },
        refundedAt: { gte: start, lt: end },
        refunds: { none: {} },
        ...(f.branchId ? { branchId: f.branchId } : {}),
      },
      select: { refundedAt: true, refundedAmount: true, refundNote: true, student: { select: { fullName: true, studentCode: true } } },
      take: 20000,
    }),
  ]);
  const rows: ReportRow[] = [
    ...list.map((r) => ({
      at: r.createdAt,
      row: {
        date: dt(r.createdAt),
        code: r.payment.student.studentCode,
        student: r.payment.student.fullName,
        method: r.methodLabel || METHOD_UZ[r.method] || r.method,
        reason: r.reason,
        amount: r.amount,
      } as ReportRow,
    })),
    ...legacy.map((r) => ({
      at: r.refundedAt as Date,
      row: { date: dt(r.refundedAt), code: r.student.studentCode, student: r.student.fullName, method: null, reason: r.refundNote, amount: r.refundedAmount } as ReportRow,
    })),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .map((x) => x.row);
  return {
    columns: [col('date', 'Vaqt', 'datetime'), col('code', 'Kod'), col('student', "O'quvchi"), col('method', 'Usul'), col('reason', 'Sabab'), col('amount', 'Summa', 'money')],
    rows,
    summary: [cnt(rows), { label: 'Jami qaytarilgan', value: sum(rows, 'amount'), type: 'money' }],
  };
};

const salaries: Producer = async (centerId, f) => {
  const month = monthOfRange(f.range);
  const sheet = await getPayroll(centerId, month);
  const rows: ReportRow[] = [...sheet.teachers, ...sheet.others].map((r) => ({
    name: r.fullName,
    role: r.role,
    groups: r.groups.length,
    accrued: r.accrued,
    paid: r.paid,
    remainder: r.remainder,
  }));
  return {
    columns: [col('name', 'Xodim'), col('role', 'Lavozim'), col('groups', 'Guruhlar', 'int'), col('accrued', 'Hisoblangan', 'money'), col('paid', "To'langan", 'money'), col('remainder', 'Qoldiq', 'money')],
    rows,
    summary: [
      { label: 'Oy', value: sheet.monthLabel, type: 'text' },
      { label: 'Hisoblangan', value: sheet.totals.accrued, type: 'money' },
      { label: "To'langan", value: sheet.totals.paid, type: 'money' },
      { label: 'Qoldiq', value: sheet.totals.remainder, type: 'money' },
    ],
  };
};

const debtAging: Producer = async (centerId, f) => {
  const res = await listDebtorsCrm(centerId, { groupId: f.groupId ?? undefined, teacherId: f.teacherId ?? undefined });
  const label = new Map<string, string>(AGING_BUCKETS.map((b) => [b.key, b.label]));
  const rows: ReportRow[] = res.rows.map((r) => ({
    code: r.studentCode,
    name: r.fullName,
    phone: r.phone,
    groups: r.groups.map((g) => g.name).join(', ') || null,
    debt: r.debt,
    oldest: r.oldestDue,
    age: r.ageDays,
    bucket: label.get(r.agingBucket) ?? r.agingBucket,
    lastPay: ymd(r.lastPaymentAt),
    manager: r.responsibleName,
  }));
  return {
    columns: [col('code', 'Kod'), col('name', 'Ism'), col('phone', 'Telefon'), col('groups', 'Guruhlar'), col('debt', 'Qarz', 'money'), col('oldest', 'Eng eski muddat', 'date'), col('age', 'Kechikish (kun)', 'int'), col('bucket', 'Oraliq'), col('lastPay', "Oxirgi to'lov", 'date'), col('manager', "Mas'ul")],
    rows,
    summary: [{ label: 'Qarzdorlar', value: rows.length, type: 'int' }, { label: 'Jami qarz', value: sum(rows, 'debt'), type: 'money' }],
  };
};

// ---------------------------------------------------------------------------
// Aloqa va xodimlar
// ---------------------------------------------------------------------------

const MSG_STATUS_UZ: Record<string, string> = { PENDING: 'Kutilmoqda', SENT: 'Yuborildi', DRY_RUN: 'Sinov (yuborilmagan)', FAILED: 'Xato', SKIPPED: "O'tkazib yuborildi" };

function messageReport(channel: 'SMS' | 'TELEGRAM'): Producer {
  return async (centerId, f) => {
    const { start, end } = rangeToUtc(f.range);
    const list = await prisma.messageLog.findMany({
      where: { centerId, channel, createdAt: { gte: start, lt: end } },
      select: { createdAt: true, kind: true, event: true, recipientName: true, phone: true, telegramId: true, status: true, error: true, text: true },
      orderBy: { createdAt: 'desc' },
      take: 20000,
    });
    const rows: ReportRow[] = list.map((m) => ({
      date: dt(m.createdAt),
      recipient: m.recipientName,
      to: channel === 'SMS' ? m.phone : m.telegramId,
      kind: m.event ?? m.kind,
      status: MSG_STATUS_UZ[m.status] ?? m.status,
      error: m.error,
      text: m.text.length > 200 ? `${m.text.slice(0, 200)}…` : m.text,
    }));
    const by = (s: string) => list.filter((m) => m.status === s).length;
    return {
      columns: [col('date', 'Vaqt', 'datetime'), col('recipient', 'Qabul qiluvchi'), col('to', channel === 'SMS' ? 'Telefon' : 'Telegram ID'), col('kind', 'Turi'), col('status', 'Holat'), col('error', 'Xato'), col('text', 'Matn')],
      rows,
      summary: [cnt(rows), { label: 'Yuborildi', value: by('SENT'), type: 'int' }, { label: 'Xato', value: by('FAILED'), type: 'int' }],
    };
  };
}

const ROLE_UZ: Record<string, string> = { ADMIN: 'Admin', MANAGER: 'Menejer', RECEPTION: 'Qabulxona', MARKETER: 'Marketolog', ACCOUNTANT: 'Buxgalter', TEACHER: "O'qituvchi", STUDENT: "O'quvchi", PARENT: 'Ota-ona' };

function auditReport(login: boolean): Producer {
  return async (centerId, f) => {
    const { start, end } = rangeToUtc(f.range);
    const list = await prisma.auditLog.findMany({
      where: { centerId, createdAt: { gte: start, lt: end }, action: login ? 'LOGIN' : { not: 'LOGIN' } },
      select: { createdAt: true, actorName: true, actorRole: true, section: true, action: true, summary: true, ip: true },
      orderBy: { createdAt: 'desc' },
      take: 20000,
    });
    const rows: ReportRow[] = list.map((a) => ({
      date: dt(a.createdAt),
      actor: a.actorName,
      role: a.actorRole ? (ROLE_UZ[a.actorRole] ?? a.actorRole) : null,
      ...(login ? { ip: a.ip } : { section: a.section, action: a.action, summary: a.summary }),
    }));
    const columns = login
      ? [col('date', 'Vaqt', 'datetime'), col('actor', 'Foydalanuvchi'), col('role', 'Lavozim'), col('ip', 'IP')]
      : [col('date', 'Vaqt', 'datetime'), col('actor', 'Xodim'), col('role', 'Lavozim'), col('section', "Bo'lim"), col('action', 'Amal'), col('summary', 'Tavsif')];
    return { columns, rows, summary: [cnt(rows)] };
  };
}

export const PRODUCERS: Record<string, Producer> = {
  'new-leads': newLeads,
  'lead-sources': leadSources,
  'lead-conversions': leadConversions,
  'lost-leads': lostLeads,
  'leads-by-manager': leadsByManager,
  'student-status': studentStatus,
  'departed-students': departedStudents,
  'frozen-students': frozenStudents,
  'trial-lessons': trialLessons,
  attendance,
  'academic-performance': academicPerformance,
  'teacher-workload': teacherWorkload,
  'group-occupancy': groupOccupancy,
  payments,
  charges,
  expenses,
  discounts,
  refunds,
  salaries,
  'debt-aging': debtAging,
  'sms-history': messageReport('SMS'),
  'telegram-history': messageReport('TELEGRAM'),
  'employee-activity': auditReport(false),
  'login-history': auditReport(true),
};

export async function runReport(key: string, centerId: string, f: ReportFilters, today: string): Promise<ReportResult> {
  const p = PRODUCERS[key];
  if (!p) throw new Error(`Hisobot topilmadi: ${key}`);
  return p(centerId, f, today);
}

export type { Cell, DateRange };
