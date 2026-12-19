/**
 * Guruh profili tablari uchun ma'lumot yuklovchilar (DB bilan). Hamma so'rov `centerId` va `groupId` bilan cheklangan;
 * ruxsat tekshiruvi marshrutda (GROUP_TAB_NEEDS). Imtihon va ballar bo'limlari hali yo'q: soxta ma'lumot ko'rsatilmaydi.
 */
import { prisma } from '@/lib/prisma';
import { getBalances } from '@/lib/billing-service';
import type { Action, Section } from '@/lib/permissions';

export const GROUP_TABS = [
  'students',
  'attendance',
  'grades',
  'homework',
  'exams',
  'online-tests',
  'points',
  'discounts',
  'finance',
  'history',
] as const;
export type GroupTab = (typeof GROUP_TABS)[number];
export const isGroupTab = (v: unknown): v is GroupTab => typeof v === 'string' && (GROUP_TABS as readonly string[]).includes(v);

export const GROUP_TAB_LABELS: Record<GroupTab, string> = {
  students: "O'quvchilar",
  attendance: 'Davomat',
  grades: 'Baholar',
  homework: 'Uy vazifalari',
  exams: 'Imtihonlar',
  'online-tests': 'Onlayn testlar',
  points: 'Ballar',
  discounts: 'Chegirmalar',
  finance: 'Moliyaviy xulosa',
  history: 'Tarix',
};

/** Tabni ko'rish uchun kamida bittasi yetarli huquqlar */
export const GROUP_TAB_NEEDS: Record<GroupTab, ReadonlyArray<readonly [Section, Action]>> = {
  students: [['groups', 'view']],
  attendance: [['attendance', 'view']],
  grades: [['attendance', 'view']],
  homework: [
    ['attendance', 'view'],
    ['tests', 'view'],
  ],
  exams: [['groups', 'view']],
  'online-tests': [['tests', 'view']],
  points: [['groups', 'view']],
  discounts: [['finance', 'view']],
  finance: [['finance', 'view']],
  history: [['audit', 'view']],
};

export const GROUP_PLACEHOLDERS: Partial<Record<GroupTab, { title: string; text: string }>> = {
  exams: {
    title: 'Imtihonlar',
    text: "Imtihonlar moduli keyingi bosqichda qo'shiladi. Hozircha guruhning onlayn test natijalari «Onlayn testlar» bo'limida.",
  },
  points: {
    title: 'Ballar va tangalar',
    text: "Ballar, tangalar va yutuqlar tizimi keyingi bosqichda qo'shiladi.",
  },
};

const MAX_ROWS = 5000;
const LIST_LIMIT = 60;

const pct = (part: number, total: number): number | null => (total > 0 ? Math.round((part / total) * 1000) / 10 : null);
const avg = (values: number[]): number | null =>
  values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;

export async function loadGroupStudents(centerId: string, groupId: string, withBalance: boolean) {
  const [members, att] = await Promise.all([
    prisma.groupStudent.findMany({
      where: { centerId, groupId },
      orderBy: { joinedAt: 'asc' },
      select: {
        id: true,
        joinedAt: true,
        student: { select: { id: true, fullName: true, phone: true, studentCode: true, studentStatus: true, isActive: true } },
      },
    }),
    prisma.attendance.groupBy({
      by: ['studentId', 'status'],
      where: { centerId, lesson: { groupId } },
      _count: { _all: true },
    }),
  ]);
  const rates = new Map<string, { present: number; late: number; absent: number }>();
  for (const a of att) {
    const r = rates.get(a.studentId) ?? { present: 0, late: 0, absent: 0 };
    if (a.status === 'PRESENT') r.present += a._count._all;
    else if (a.status === 'LATE') r.late += a._count._all;
    else r.absent += a._count._all;
    rates.set(a.studentId, r);
  }
  const balances = withBalance
    ? await getBalances(centerId, members.map((m) => m.student.id))
    : new Map<string, { balance: number }>();
  return {
    members: members.map((m) => {
      const r = rates.get(m.student.id) ?? { present: 0, late: 0, absent: 0 };
      const total = r.present + r.late + r.absent;
      return {
        id: m.student.id,
        fullName: m.student.fullName,
        phone: m.student.phone,
        studentCode: m.student.studentCode,
        studentStatus: m.student.studentStatus,
        isActive: m.student.isActive,
        joinedAt: m.joinedAt,
        lessons: total,
        attendanceRate: pct(r.present + r.late, total),
        balance: withBalance ? (balances.get(m.student.id)?.balance ?? 0) : null,
      };
    }),
  };
}

export async function loadGroupAttendance(centerId: string, groupId: string) {
  const sessions = await prisma.lessonSession.findMany({
    where: { centerId, groupId },
    orderBy: { lessonDate: 'desc' },
    take: LIST_LIMIT,
    select: {
      id: true,
      lessonDate: true,
      topic: true,
      attendances: { select: { status: true } },
    },
  });
  const items = sessions.map((s) => {
    let present = 0;
    let late = 0;
    let absent = 0;
    for (const a of s.attendances) {
      if (a.status === 'PRESENT') present++;
      else if (a.status === 'LATE') late++;
      else absent++;
    }
    return {
      id: s.id,
      lessonDate: s.lessonDate,
      topic: s.topic,
      present,
      late,
      absent,
      rate: pct(present + late, present + late + absent),
    };
  });
  const total = items.reduce((n, i) => n + i.present + i.late + i.absent, 0);
  const came = items.reduce((n, i) => n + i.present + i.late, 0);
  return { summary: { lessons: items.length, rate: pct(came, total) }, items };
}

export async function loadGroupGrades(centerId: string, groupId: string) {
  const rows = await prisma.attendance.findMany({
    where: { centerId, lesson: { groupId }, OR: [{ score: { not: null } }, { homeworkGrade: { not: null } }] },
    take: MAX_ROWS,
    select: {
      studentId: true,
      score: true,
      homeworkGrade: true,
      student: { select: { fullName: true } },
    },
  });
  const byStudent = new Map<string, { name: string; scores: number[]; excellent: number; good: number; bad: number }>();
  for (const r of rows) {
    const e = byStudent.get(r.studentId) ?? { name: r.student.fullName, scores: [], excellent: 0, good: 0, bad: 0 };
    if (r.score !== null) e.scores.push(r.score);
    if (r.homeworkGrade === 'EXCELLENT') e.excellent++;
    else if (r.homeworkGrade === 'GOOD') e.good++;
    else if (r.homeworkGrade === 'UNSATISFACTORY') e.bad++;
    byStudent.set(r.studentId, e);
  }
  const students = [...byStudent.entries()]
    .map(([id, e]) => ({ id, fullName: e.name, average: avg(e.scores), graded: e.scores.length, excellent: e.excellent, good: e.good, unsatisfactory: e.bad }))
    .sort((a, b) => (b.average ?? -1) - (a.average ?? -1));
  return { average: avg(students.flatMap((s) => (s.average === null ? [] : [s.average]))), students };
}

export async function loadGroupHomework(centerId: string, groupId: string) {
  const [memberCount, assignments] = await Promise.all([
    prisma.groupStudent.count({ where: { centerId, groupId } }),
    prisma.assignment.findMany({
      where: { centerId, groupId, type: 'HOMEWORK' },
      orderBy: { createdAt: 'desc' },
      take: LIST_LIMIT,
      select: {
        id: true,
        title: true,
        dueDate: true,
        createdAt: true,
        submissions: { select: { score: true } },
      },
    }),
  ]);
  return {
    members: memberCount,
    items: assignments.map((a) => ({
      id: a.id,
      title: a.title,
      dueDate: a.dueDate,
      createdAt: a.createdAt,
      submitted: a.submissions.length,
      averageScore: avg(a.submissions.flatMap((s) => (s.score === null ? [] : [s.score]))),
    })),
  };
}

export async function loadGroupOnlineTests(centerId: string, groupId: string) {
  const tests = await prisma.assignment.findMany({
    where: { centerId, groupId, type: 'QUIZ' },
    orderBy: { createdAt: 'desc' },
    take: LIST_LIMIT,
    select: {
      id: true,
      title: true,
      passPercent: true,
      createdAt: true,
      attempts: { where: { status: 'SUBMITTED' }, select: { studentId: true, percent: true, passed: true } },
    },
  });
  return {
    items: tests.map((t) => ({
      id: t.id,
      title: t.title,
      passPercent: t.passPercent,
      createdAt: t.createdAt,
      attempts: t.attempts.length,
      students: new Set(t.attempts.map((a) => a.studentId)).size,
      averagePercent: avg(t.attempts.flatMap((a) => (a.percent === null ? [] : [a.percent]))),
      passed: t.attempts.filter((a) => a.passed === true).length,
    })),
  };
}

export async function loadGroupDiscounts(centerId: string, groupId: string) {
  const rows = await prisma.studentPrice.findMany({
    where: { centerId, groupId },
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: {
      id: true,
      price: true,
      discountPercent: true,
      discountAmount: true,
      validFrom: true,
      validTo: true,
      note: true,
      student: { select: { id: true, fullName: true } },
    },
  });
  return { items: rows };
}

/** Moliyaviy xulosa: faqat shu guruh hisoblari. Mavjud yozuvlar o'zgartirilmaydi, faqat o'qiladi. */
export async function loadGroupFinance(centerId: string, groupId: string) {
  const [charged, refunded, paid, members] = await Promise.all([
    prisma.charge.aggregate({ where: { centerId, groupId, status: 'ACTIVE' }, _sum: { amount: true }, _count: { _all: true } }),
    prisma.chargeRefund.aggregate({ where: { centerId, charge: { groupId } }, _sum: { amount: true } }),
    prisma.payment.aggregate({
      where: { centerId, groupId, voidedAt: null, purpose: 'TUITION' },
      _sum: { amount: true, refundedAmount: true },
      _count: { _all: true },
    }),
    prisma.groupStudent.findMany({ where: { centerId, groupId }, select: { studentId: true } }),
  ]);
  const balances = await getBalances(centerId, members.map((m) => m.studentId));
  let debtors = 0;
  let debt = 0;
  for (const m of members) {
    const b = balances.get(m.studentId)?.balance ?? 0;
    if (b < 0) {
      debtors++;
      debt += -b;
    }
  }
  const chargedAmount = charged._sum.amount ?? 0;
  const refundedAmount = refunded._sum.amount ?? 0;
  return {
    charged: chargedAmount,
    chargeRefunds: refundedAmount,
    netCharged: chargedAmount - refundedAmount,
    chargesCount: charged._count._all,
    // Guruhga belgilangan to'lovlar (hisobotlar uchun belgi; balansga ta'sir qilmaydi)
    paymentsTagged: Math.max(0, (paid._sum.amount ?? 0) - (paid._sum.refundedAmount ?? 0)),
    paymentsCount: paid._count._all,
    students: members.length,
    debtors,
    debt,
  };
}

export async function loadGroupHistory(centerId: string, groupId: string) {
  // Guruhning o'zi, uning a'zolari va dars o'zgarishlariga tegishli yozuvlar
  const rows = await prisma.auditLog.findMany({
    where: {
      centerId,
      OR: [
        { entityType: 'Group', entityId: groupId },
        { entityType: 'GroupStudent', entityId: { startsWith: `${groupId}:` } },
        { entityType: 'GroupStudent', after: { path: ['groupId'], equals: groupId } },
        { entityType: 'GroupWaitlist', entityId: { startsWith: `${groupId}:` } },
        { entityType: 'GroupWaitlist', after: { path: ['groupId'], equals: groupId } },
        { entityType: 'LessonException', after: { path: ['groupId'], equals: groupId } },
        { entityType: 'LessonException', before: { path: ['groupId'], equals: groupId } },
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: { id: true, action: true, summary: true, actorName: true, createdAt: true },
  });
  return { items: rows };
}
