import { prisma } from './prisma';
import { getBalances } from './billing-service';
import { tashkentYmd } from './billing';
import { refundEvents } from './finance-report';
import { loadCalendar } from './group-schedule-service';
import type { Occurrence } from './group-schedule';
import { ensureLeadConfig } from './lead-service';
import {
  FREQUENT_ABSENT_THRESHOLD,
  METRIC_BY_KEY,
  attendanceCounts,
  bucketize,
  delta,
  metricsOfTab,
  minutesBetween,
  netCashFlow,
  pct,
  pickGranularity,
  previousRange,
  rangeToUtc,
  reduceRows,
  roomAvailableMinutes,
  daysInRange,
  type AnalyticsRow,
  type AnalyticsTab,
  type DateRange,
  type MetricDef,
} from './analytics-core';

/**
 * Phase 9 — Tahlil markazi servisi. Faqat O'QIYDI.
 *
 * Har bir metrika bitta "qatorlar ishlab chiqaruvchisi" (`PRODUCERS`) orqali aniqlanadi. KPI qiymati ham,
 * drill-down ro'yxati ham aynan shu qatorlardan olinadi (`reduceRows`), shuning uchun ular farq qila olmaydi.
 * Markaz doim sessiyadan; `branchId` chaqiruvchi tomonidan markazga tegishliligi tekshirilgan bo'ladi.
 */

export interface Ctx {
  centerId: string;
  branchId: string | null;
  /** Toshkent bo'yicha bugungi sana */
  today: string;
  /** So'rov ichida takror yuklashdan saqlovchi kesh */
  memo: Map<string, Promise<unknown>>;
}

export const makeCtx = (centerId: string, branchId: string | null, today: string): Ctx => ({
  centerId,
  branchId,
  today,
  memo: new Map(),
});

function memo<T>(ctx: Ctx, key: string, fn: () => Promise<T>): Promise<T> {
  let p = ctx.memo.get(key) as Promise<T> | undefined;
  if (!p) {
    p = fn();
    ctx.memo.set(key, p);
  }
  return p;
}

const rk = (r: DateRange) => `${r.from}_${r.to}`;
const ymd = (d: Date) => tashkentYmd(d);
const money = (n: number) => `${n.toLocaleString('ru-RU').replace(/\u00a0/g, ' ')} so'm`;

type Producer = (ctx: Ctx, range: DateRange) => Promise<AnalyticsRow[]>;

// ---------------------------------------------------------------------------
// Umumiy yuklovchilar
// ---------------------------------------------------------------------------

const studentWhere = (ctx: Ctx) => ({
  centerId: ctx.centerId,
  role: 'STUDENT' as const,
  ...(ctx.branchId ? { branchId: ctx.branchId } : {}),
});

const studentHref = (id: string) => `/dashboard/students/${id}`;

/** Davrdagi to'lovlar (bekor qilinmagan), qaytarish hodisalari bilan */
async function loadPayments(ctx: Ctx, range: DateRange) {
  const { start, end } = rangeToUtc(range);
  return memo(ctx, `pay:${rk(range)}`, () =>
    prisma.payment.findMany({
      where: {
        centerId: ctx.centerId,
        voidedAt: null,
        ...(ctx.branchId ? { branchId: ctx.branchId } : {}),
        OR: [
          { paidAt: { gte: start, lt: end } },
          { refundedAt: { gte: start, lt: end } },
          { refunds: { some: { createdAt: { gte: start, lt: end } } } },
        ],
      },
      select: {
        id: true,
        amount: true,
        purpose: true,
        paidAt: true,
        createdById: true,
        refundedAmount: true,
        refundedAt: true,
        refunds: { select: { amount: true, createdAt: true } },
        student: { select: { id: true, fullName: true } },
      },
      orderBy: { paidAt: 'desc' },
    })
  );
}

async function loadExpenses(ctx: Ctx, range: DateRange) {
  const { start, end } = rangeToUtc(range);
  return memo(ctx, `exp:${rk(range)}`, () =>
    prisma.expense.findMany({
      where: {
        centerId: ctx.centerId,
        ...(ctx.branchId ? { branchId: ctx.branchId } : {}),
        spentAt: { gte: start, lt: end },
      },
      select: { id: true, title: true, category: true, amount: true, spentAt: true },
      orderBy: { spentAt: 'desc' },
    })
  );
}

async function loadLeads(ctx: Ctx, range: DateRange) {
  const { start, end } = rangeToUtc(range);
  await ensureLeadConfig(ctx.centerId);
  return memo(ctx, `leads:${rk(range)}`, async () => {
    const [leads, stages, sources, reasons, users] = await Promise.all([
      prisma.lead.findMany({
        where: {
          centerId: ctx.centerId,
          archivedAt: null,
          ...(ctx.branchId ? { branchId: ctx.branchId } : {}),
          createdAt: { gte: start, lt: end },
        },
        select: {
          id: true,
          fullName: true,
          status: true,
          stageId: true,
          sourceId: true,
          responsibleId: true,
          lostReasonId: true,
          utmCampaign: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.leadStage.findMany({ where: { centerId: ctx.centerId }, orderBy: { position: 'asc' }, select: { id: true, name: true } }),
      prisma.leadSourceDef.findMany({ where: { centerId: ctx.centerId }, select: { id: true, name: true } }),
      prisma.leadLostReason.findMany({ where: { centerId: ctx.centerId }, select: { id: true, name: true } }),
      prisma.user.findMany({ where: { centerId: ctx.centerId, role: { not: 'STUDENT' } }, select: { id: true, fullName: true } }),
    ]);
    return {
      leads,
      stages: new Map(stages.map((s) => [s.id, s.name])),
      stageOrder: stages.map((s) => s.id),
      sources: new Map(sources.map((s) => [s.id, s.name])),
      reasons: new Map(reasons.map((r) => [r.id, r.name])),
      users: new Map(users.map((u) => [u.id, u.fullName])),
    };
  });
}

type LeadData = Awaited<ReturnType<typeof loadLeads>>;

const NONE = 'none';
function leadRow(d: LeadData, l: LeadData['leads'][number]): AnalyticsRow {
  return {
    id: l.id,
    title: l.fullName,
    sub: [d.stages.get(l.stageId ?? '') ?? l.status, d.sources.get(l.sourceId ?? '') ?? null].filter(Boolean).join(' · '),
    date: ymd(l.createdAt),
    num: l.status === 'ENROLLED' ? 1 : 0,
    den: 1,
    href: '/dashboard/leads',
    dims: {
      status: l.status,
      stage: l.stageId ?? NONE,
      source: l.sourceId ?? NONE,
      manager: l.responsibleId ?? NONE,
      reason: l.status === 'LOST' ? l.lostReasonId ?? NONE : null,
      campaign: l.utmCampaign ?? NONE,
    },
  };
}

async function loadCal(ctx: Ctx, range: DateRange) {
  return memo(ctx, `cal:${rk(range)}`, () =>
    loadCalendar(ctx.centerId, range.from, range.to, ctx.branchId ? { branchId: ctx.branchId } : {})
  );
}

async function loadRooms(ctx: Ctx) {
  return memo(ctx, 'rooms', () =>
    prisma.room.findMany({
      where: { centerId: ctx.centerId, ...(ctx.branchId ? { branchId: ctx.branchId } : {}) },
      select: { id: true, name: true, branch: { select: { name: true } } },
      orderBy: { name: 'asc' },
    })
  );
}

async function loadTeacherNames(ctx: Ctx) {
  return memo(ctx, 'teachers', async () => {
    const rows = await prisma.user.findMany({
      where: { centerId: ctx.centerId, role: { not: 'STUDENT' } },
      select: { id: true, fullName: true },
    });
    return new Map(rows.map((u) => [u.id, u.fullName]));
  });
}

async function loadAttendance(ctx: Ctx, range: DateRange) {
  return memo(ctx, `att:${rk(range)}`, () =>
    prisma.attendance.findMany({
      where: {
        centerId: ctx.centerId,
        lesson: {
          lessonDate: { gte: range.from, lte: range.to },
          ...(ctx.branchId ? { group: { branchId: ctx.branchId } } : {}),
        },
      },
      select: {
        id: true,
        status: true,
        excused: true,
        studentId: true,
        student: { select: { fullName: true } },
        lesson: { select: { lessonDate: true, groupId: true, group: { select: { name: true, teacherId: true } } } },
      },
      orderBy: { lesson: { lessonDate: 'desc' } },
    })
  );
}

// ---------------------------------------------------------------------------
// Qatorlar ishlab chiqaruvchilari
// ---------------------------------------------------------------------------

async function debtorRows(ctx: Ctx): Promise<AnalyticsRow[]> {
  const students = await memo(ctx, 'debtStudents', () =>
    prisma.user.findMany({ where: studentWhere(ctx), select: { id: true, fullName: true, phone: true } })
  );
  const balances = await memo(ctx, 'balances', () => getBalances(ctx.centerId));
  return students
    .map((s) => ({ s, debt: -(balances.get(s.id)?.balance ?? 0) }))
    .filter((x) => x.debt > 0)
    .sort((a, b) => b.debt - a.debt)
    .map(({ s, debt }) => ({ id: s.id, title: s.fullName, sub: s.phone, amount: debt, href: '/dashboard/debtors' }));
}

async function roomRows(ctx: Ctx, range: DateRange): Promise<AnalyticsRow[]> {
  const [rooms, cal] = await Promise.all([loadRooms(ctx), loadCal(ctx, range)]);
  const avail = roomAvailableMinutes(1, range);
  const booked = new Map<string, number>();
  for (const o of cal.occurrences) {
    if (o.status !== 'SCHEDULED' || !o.roomId) continue;
    booked.set(o.roomId, (booked.get(o.roomId) ?? 0) + minutesBetween(o.start, o.end));
  }
  return rooms.map((r) => {
    const b = booked.get(r.id) ?? 0;
    return {
      id: r.id,
      title: r.name,
      sub: `${r.branch.name} · ${Math.round(b / 60)} soat band / ${Math.round(avail / 60)} soat`,
      num: b,
      den: avail,
      dims: { room: r.id },
    };
  });
}

async function attendanceRows(ctx: Ctx, range: DateRange): Promise<AnalyticsRow[]> {
  const rows = await loadAttendance(ctx, range);
  return rows.map((a) => {
    const c = attendanceCounts(a.status, a.excused);
    return {
      id: a.id,
      title: a.student.fullName,
      sub: `${a.lesson.group.name} · ${a.status === 'ABSENT' ? (a.excused ? 'uzrli kelmagan' : 'kelmagan') : a.status === 'LATE' ? 'kechikdi' : 'keldi'}`,
      date: a.lesson.lessonDate,
      num: c.num,
      den: c.den,
      href: studentHref(a.studentId),
      dims: { teacher: a.lesson.group.teacherId, group: a.lesson.groupId, student: a.studentId },
    };
  });
}

async function missingAttendanceRows(ctx: Ctx, range: DateRange): Promise<AnalyticsRow[]> {
  // Faqat o'tib ketgan kunlar (bugun hali tugamagan)
  const to = range.to >= ctx.today ? prevDay(ctx.today) : range.to;
  if (to < range.from) return [];
  const r2 = { from: range.from, to };
  const cal = await loadCal(ctx, r2);
  const occ = cal.occurrences.filter((o) => o.status === 'SCHEDULED');
  if (occ.length === 0) return [];
  const groupIds = [...new Set(occ.map((o) => o.groupId))];
  const [sessions, members] = await Promise.all([
    prisma.lessonSession.findMany({
      where: { centerId: ctx.centerId, groupId: { in: groupIds }, lessonDate: { gte: r2.from, lte: r2.to }, attendances: { some: {} } },
      select: { groupId: true, lessonDate: true },
    }),
    prisma.groupStudent.groupBy({ by: ['groupId'], where: { centerId: ctx.centerId, groupId: { in: groupIds } }, _count: { _all: true } }),
  ]);
  const done = new Set(sessions.map((s) => `${s.groupId}|${s.lessonDate}`));
  const hasMembers = new Set(members.map((m) => m.groupId));
  const names = await loadTeacherNames(ctx);
  const seen = new Set<string>();
  const out: AnalyticsRow[] = [];
  for (const o of occ) {
    const key = `${o.groupId}|${o.date}`;
    if (done.has(key) || !hasMembers.has(o.groupId) || seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: key,
      title: o.groupName,
      sub: `${names.get(o.teacherId) ?? "O'qituvchi"} · ${o.start}–${o.end}`,
      date: o.date,
      href: `/dashboard/groups/${o.groupId}`,
      dims: { teacher: o.teacherId, group: o.groupId },
    });
  }
  return out.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
}

function prevDay(d: string): string {
  return new Date(Date.parse(`${d}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
}

const PRODUCERS: Record<string, Producer> = {
  // --- Umumiy ko'rinish ---
  async active_students(ctx) {
    const rows = await prisma.user.findMany({
      where: { ...studentWhere(ctx), studentStatus: 'ACTIVE', isActive: true },
      select: { id: true, fullName: true, phone: true },
      orderBy: { fullName: 'asc' },
    });
    return rows.map((s) => ({ id: s.id, title: s.fullName, sub: s.phone, href: studentHref(s.id) }));
  },
  async no_group_students(ctx) {
    const rows = await prisma.user.findMany({
      where: { ...studentWhere(ctx), studentStatus: 'ACTIVE', isActive: true, enrollments: { none: {} } },
      select: { id: true, fullName: true, phone: true },
      orderBy: { fullName: 'asc' },
    });
    return rows.map((s) => ({ id: s.id, title: s.fullName, sub: s.phone, href: studentHref(s.id) }));
  },
  async trial_students(ctx, range) {
    const { start, end } = rangeToUtc(range);
    const rows = await prisma.trialLesson.findMany({
      where: {
        centerId: ctx.centerId,
        status: { not: 'CANCELLED' },
        scheduledAt: { gte: start, lt: end },
        ...(ctx.branchId ? { branchId: ctx.branchId } : {}),
      },
      select: { id: true, scheduledAt: true, status: true, courseName: true, lead: { select: { fullName: true } } },
      orderBy: { scheduledAt: 'desc' },
    });
    return rows.map((t) => ({
      id: t.id,
      title: t.lead.fullName,
      sub: [t.courseName, t.status === 'ATTENDED' ? 'qatnashdi' : t.status === 'ABSENT' ? 'kelmadi' : 'rejalashtirilgan'].filter(Boolean).join(' · '),
      date: ymd(t.scheduledAt),
      href: '/dashboard/trials',
    }));
  },
  async frozen_subscriptions(ctx) {
    const rows = await prisma.groupFreeze.findMany({
      where: {
        centerId: ctx.centerId,
        cancelledAt: null,
        fromDate: { lte: ctx.today },
        toDate: { gte: ctx.today },
        ...(ctx.branchId ? { group: { branchId: ctx.branchId } } : {}),
      },
      select: { id: true, fromDate: true, toDate: true, studentId: true, student: { select: { fullName: true } }, group: { select: { name: true } } },
      orderBy: { toDate: 'asc' },
    });
    return rows.map((f) => ({
      id: f.id,
      title: f.student.fullName,
      sub: `${f.group.name} · ${f.fromDate} → ${f.toDate}`,
      href: studentHref(f.studentId),
    }));
  },
  async active_groups(ctx) {
    const rows = await prisma.group.findMany({
      where: { centerId: ctx.centerId, isActive: true, academicStatus: 'ACTIVE', ...(ctx.branchId ? { branchId: ctx.branchId } : {}) },
      select: { id: true, name: true, teacher: { select: { fullName: true } }, _count: { select: { students: true } } },
      orderBy: { name: 'asc' },
    });
    return rows.map((g) => ({ id: g.id, title: g.name, sub: `${g.teacher.fullName} · ${g._count.students} ta o'quvchi`, href: `/dashboard/groups/${g.id}` }));
  },
  async new_students(ctx, range) {
    const { start, end } = rangeToUtc(range);
    const rows = await prisma.user.findMany({
      where: {
        ...studentWhere(ctx),
        OR: [
          { registeredOn: { gte: range.from, lte: range.to } },
          { registeredOn: null, createdAt: { gte: start, lt: end } },
        ],
      },
      select: { id: true, fullName: true, phone: true, registeredOn: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((s) => ({ id: s.id, title: s.fullName, sub: s.phone, date: s.registeredOn ?? ymd(s.createdAt), href: studentHref(s.id) }));
  },
  async departed_students(ctx, range) {
    const { start, end } = rangeToUtc(range);
    const rows = await prisma.user.findMany({
      where: { ...studentWhere(ctx), studentStatus: { in: ['GRADUATED', 'ARCHIVED'] }, statusChangedAt: { gte: start, lt: end } },
      select: { id: true, fullName: true, studentStatus: true, statusReason: true, statusChangedAt: true },
      orderBy: { statusChangedAt: 'desc' },
    });
    return rows.map((s) => ({
      id: s.id,
      title: s.fullName,
      sub: [s.studentStatus === 'GRADUATED' ? 'bitirgan' : 'arxivlangan', s.statusReason].filter(Boolean).join(' · '),
      date: s.statusChangedAt ? ymd(s.statusChangedAt) : null,
      href: studentHref(s.id),
    }));
  },
  async debtors(ctx) {
    return debtorRows(ctx);
  },
  async attendance_rate(ctx, range) {
    return attendanceRows(ctx, range);
  },
  async room_occupancy(ctx, range) {
    return roomRows(ctx, range);
  },
  // --- Moliya ---
  async cash_payments(ctx, range) {
    const pays = await loadPayments(ctx, range);
    return pays
      .filter((p) => p.purpose === 'TUITION' && inRange(ymd(p.paidAt), range))
      .map((p) => ({ id: p.id, title: p.student.fullName, sub: money(p.amount), date: ymd(p.paidAt), amount: p.amount, href: studentHref(p.student.id), dims: { cashier: p.createdById } }));
  },
  async other_income(ctx, range) {
    const pays = await loadPayments(ctx, range);
    return pays
      .filter((p) => p.purpose !== 'TUITION' && inRange(ymd(p.paidAt), range))
      .map((p) => ({ id: p.id, title: p.student.fullName, sub: `${p.purpose} · ${money(p.amount)}`, date: ymd(p.paidAt), amount: p.amount, href: studentHref(p.student.id) }));
  },
  async refunds(ctx, range) {
    const pays = await loadPayments(ctx, range);
    const out: AnalyticsRow[] = [];
    for (const p of pays) {
      let i = 0;
      for (const e of refundEvents({ refundedAmount: p.refundedAmount, refundedAt: p.refundedAt, refunds: p.refunds.map((r) => ({ amount: r.amount, at: r.createdAt })) })) {
        if (!inRange(ymd(e.at), range)) continue;
        out.push({ id: `${p.id}:${i++}`, title: p.student.fullName, sub: 'To\'lov qaytarildi', date: ymd(e.at), amount: e.amount, href: studentHref(p.student.id) });
      }
    }
    return out.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  },
  async expenses(ctx, range) {
    const rows = await loadExpenses(ctx, range);
    return rows
      .filter((e) => e.category !== 'SALARY')
      .map((e) => ({ id: e.id, title: e.title, sub: e.category, date: ymd(e.spentAt), amount: e.amount }));
  },
  async payroll(ctx, range) {
    const rows = await loadExpenses(ctx, range);
    return rows
      .filter((e) => e.category === 'SALARY')
      .map((e) => ({ id: e.id, title: e.title, sub: 'Ish haqi', date: ymd(e.spentAt), amount: e.amount, href: '/dashboard/salaries' }));
  },
  async charges(ctx, range) {
    const { start, end } = rangeToUtc(range);
    const rows = await prisma.charge.findMany({
      where: {
        centerId: ctx.centerId,
        status: 'ACTIVE',
        ...(ctx.branchId ? { group: { branchId: ctx.branchId } } : {}),
        OR: [
          { periodStart: { gte: range.from, lte: range.to } },
          { periodStart: null, createdAt: { gte: start, lt: end } },
        ],
      },
      select: {
        id: true,
        amount: true,
        kind: true,
        periodStart: true,
        createdAt: true,
        studentId: true,
        student: { select: { fullName: true } },
        group: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((c) => ({
      id: c.id,
      title: c.student.fullName,
      sub: [c.group?.name, c.kind].filter(Boolean).join(' · '),
      date: c.periodStart ?? ymd(c.createdAt),
      amount: c.amount,
      href: studentHref(c.studentId),
    }));
  },
  async outstanding_debt(ctx) {
    return debtorRows(ctx);
  },
  async net_cash_flow(ctx, range) {
    const [a, b, c, d, e] = await Promise.all([
      PRODUCERS.cash_payments(ctx, range),
      PRODUCERS.other_income(ctx, range),
      PRODUCERS.refunds(ctx, range),
      PRODUCERS.expenses(ctx, range),
      PRODUCERS.payroll(ctx, range),
    ]);
    const sign = (rows: AnalyticsRow[], s: 1 | -1, label: string): AnalyticsRow[] =>
      rows.map((r) => ({ ...r, id: `${label}:${r.id}`, sub: `${label}${r.sub ? ' · ' + r.sub : ''}`, amount: s * (r.amount ?? 0) }));
    return [
      ...sign(a, 1, "O'qish to'lovi"),
      ...sign(b, 1, 'Boshqa daromad'),
      ...sign(c, -1, 'Qaytarish'),
      ...sign(d, -1, 'Xarajat'),
      ...sign(e, -1, 'Ish haqi'),
    ].sort((x, y) => (y.date ?? '').localeCompare(x.date ?? ''));
  },
  // --- Sotuv ---
  async leads_new(ctx, range) {
    const d = await loadLeads(ctx, range);
    return d.leads.map((l) => leadRow(d, l));
  },
  async leads_enrolled(ctx, range) {
    const d = await loadLeads(ctx, range);
    return d.leads.filter((l) => l.status === 'ENROLLED').map((l) => leadRow(d, l));
  },
  async lead_conversion(ctx, range) {
    const d = await loadLeads(ctx, range);
    return d.leads.map((l) => leadRow(d, l));
  },
  async leads_lost(ctx, range) {
    const d = await loadLeads(ctx, range);
    return d.leads.filter((l) => l.status === 'LOST').map((l) => leadRow(d, l));
  },
  async trial_conversion(ctx, range) {
    const { start, end } = rangeToUtc(range);
    const rows = await prisma.trialLesson.findMany({
      where: {
        centerId: ctx.centerId,
        status: 'ATTENDED',
        scheduledAt: { gte: start, lt: end },
        ...(ctx.branchId ? { branchId: ctx.branchId } : {}),
      },
      select: { id: true, scheduledAt: true, studentId: true, lead: { select: { fullName: true } } },
      orderBy: { scheduledAt: 'desc' },
    });
    return rows.map((t) => ({
      id: t.id,
      title: t.lead.fullName,
      sub: t.studentId ? "O'quvchiga aylangan" : 'Hali aylanmagan',
      date: ymd(t.scheduledAt),
      num: t.studentId ? 1 : 0,
      den: 1,
      href: '/dashboard/trials',
    }));
  },
  // --- Ta'lim ---
  async attendance_records(ctx, range) {
    return attendanceRows(ctx, range);
  },
  async missing_attendance(ctx, range) {
    return missingAttendanceRows(ctx, range);
  },
  async frequent_absent(ctx, range) {
    const rows = await loadAttendance(ctx, range);
    const m = new Map<string, { name: string; n: number }>();
    for (const a of rows) {
      if (a.status !== 'ABSENT' || a.excused) continue;
      const e = m.get(a.studentId) ?? { name: a.student.fullName, n: 0 };
      e.n++;
      m.set(a.studentId, e);
    }
    return [...m.entries()]
      .filter(([, v]) => v.n >= FREQUENT_ABSENT_THRESHOLD)
      .sort((a, b) => b[1].n - a[1].n)
      .map(([id, v]) => ({ id, title: v.name, sub: `${v.n} marta uzrsiz kelmagan`, value: v.n, href: studentHref(id) }));
  },
  async grade_avg(ctx, range) {
    const { start, end } = rangeToUtc(range);
    const rows = await prisma.assignmentSubmission.findMany({
      where: {
        centerId: ctx.centerId,
        score: { not: null },
        gradedAt: { gte: start, lt: end },
        ...(ctx.branchId ? { assignment: { group: { branchId: ctx.branchId } } } : {}),
      },
      select: { id: true, score: true, gradedAt: true, studentId: true, student: { select: { fullName: true } }, assignment: { select: { title: true, teacherId: true } } },
      orderBy: { gradedAt: 'desc' },
    });
    return rows.map((s) => ({
      id: s.id,
      title: s.student.fullName,
      sub: `${s.assignment.title} · ${s.score} ball`,
      date: s.gradedAt ? ymd(s.gradedAt) : null,
      value: s.score,
      href: studentHref(s.studentId),
      dims: { teacher: s.assignment.teacherId },
    }));
  },
  async exam_pass_rate(ctx, range) {
    const rows = await examAttempts(ctx, range);
    return rows
      .filter((a) => a.passed !== null)
      .map((a) => ({ id: a.id, title: a.student.fullName, sub: `${a.assignment.title} · ${a.percent ?? 0}%`, date: a.submittedAt ? ymd(a.submittedAt) : null, num: a.passed ? 1 : 0, den: 1, href: studentHref(a.studentId) }));
  },
  async exam_avg(ctx, range) {
    const rows = await examAttempts(ctx, range);
    return rows
      .filter((a) => a.percent !== null)
      .map((a) => ({ id: a.id, title: a.student.fullName, sub: a.assignment.title, date: a.submittedAt ? ymd(a.submittedAt) : null, value: a.percent, href: studentHref(a.studentId) }));
  },
  // --- Jadval ---
  async lessons_scheduled(ctx, range) {
    return occRows(ctx, range, (o) => o.status === 'SCHEDULED');
  },
  async lessons_cancelled(ctx, range) {
    return occRows(ctx, range, (o) => o.status === 'CANCELLED');
  },
  async lessons_moved(ctx, range) {
    return occRows(ctx, range, (o) => o.status === 'MOVED');
  },
  async schedule_conflicts(ctx, range) {
    const cal = await loadCal(ctx, range);
    const label = { teacher: "O'qituvchi", room: 'Xona', group: 'Guruh', student: "O'quvchi" } as const;
    return cal.conflicts.map((c, i) => ({
      id: `${c.type}:${c.subjectId}:${c.date}:${c.a.groupId}:${c.b.groupId}:${i}`,
      title: `${label[c.type]} to'qnashuvi`,
      sub: `${c.a.groupName} (${c.a.start}–${c.a.end}) ↔ ${c.b.groupName} (${c.b.start}–${c.b.end})`,
      date: c.date,
      href: `/dashboard/groups/${c.a.groupId}`,
    }));
  },
  async room_load(ctx, range) {
    return roomRows(ctx, range);
  },
  // --- Xodimlar ---
  async staff_payments(ctx, range) {
    const pays = await loadPayments(ctx, range);
    const names = await loadTeacherNames(ctx);
    return pays
      .filter((p) => inRange(ymd(p.paidAt), range))
      .map((p) => ({
        id: p.id,
        title: p.student.fullName,
        sub: `${p.createdById ? names.get(p.createdById) ?? 'Xodim' : "Noma'lum"} · ${money(p.amount)}`,
        date: ymd(p.paidAt),
        amount: p.amount,
        href: studentHref(p.student.id),
        dims: { cashier: p.createdById ?? NONE },
      }));
  },
  async kpi_scores(ctx, range) {
    const months = monthsBetween(range);
    const rows = await prisma.kpiRecord.findMany({
      where: { centerId: ctx.centerId, month: { in: months }, ...(ctx.branchId ? { user: { branchId: ctx.branchId } } : {}) },
      select: { id: true, month: true, score: true, userId: true, user: { select: { fullName: true, role: true } } },
      orderBy: [{ month: 'desc' }],
    });
    return rows.map((k) => ({ id: k.id, title: k.user.fullName, sub: `${k.month} · ${k.user.role}`, value: k.score, href: '/dashboard/kpi', dims: { staff: k.userId } }));
  },
};

function inRange(date: string, r: DateRange): boolean {
  return date >= r.from && date <= r.to;
}

function monthsBetween(r: DateRange): string[] {
  const out: string[] = [];
  let y = Number(r.from.slice(0, 4));
  let m = Number(r.from.slice(5, 7));
  const ey = Number(r.to.slice(0, 4));
  const em = Number(r.to.slice(5, 7));
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

async function examAttempts(ctx: Ctx, range: DateRange) {
  const { start, end } = rangeToUtc(range);
  return memo(ctx, `exam:${rk(range)}`, () =>
    prisma.quizAttempt.findMany({
      where: {
        centerId: ctx.centerId,
        status: 'SUBMITTED',
        submittedAt: { gte: start, lt: end },
        ...(ctx.branchId ? { assignment: { group: { branchId: ctx.branchId } } } : {}),
      },
      select: { id: true, percent: true, passed: true, submittedAt: true, studentId: true, student: { select: { fullName: true } }, assignment: { select: { title: true, teacherId: true } } },
      orderBy: { submittedAt: 'desc' },
    })
  );
}

async function occRows(ctx: Ctx, range: DateRange, pick: (o: Occurrence) => boolean): Promise<AnalyticsRow[]> {
  const [cal, names] = await Promise.all([loadCal(ctx, range), loadTeacherNames(ctx)]);
  return cal.occurrences.filter(pick).map((o, i) => ({
    id: `${o.groupId}:${o.date}:${o.start}:${i}`,
    title: o.groupName,
    sub: `${names.get(o.teacherId) ?? "O'qituvchi"} · ${o.start}–${o.end}${o.note ? ' · ' + o.note : ''}`,
    date: o.date,
    href: `/dashboard/groups/${o.groupId}`,
    dims: { teacher: o.teacherId, room: o.roomId ?? NONE, group: o.groupId },
  }));
}

// ---------------------------------------------------------------------------
// Ochiq API
// ---------------------------------------------------------------------------

export interface MetricResult {
  key: string;
  label: string;
  definition: string;
  unit: MetricDef['unit'];
  good: MetricDef['good'];
  snapshot: boolean;
  value: number | null;
  previous: number | null;
  delta: ReturnType<typeof delta>;
  count: number;
}

export async function computeMetric(ctx: Ctx, def: MetricDef, range: DateRange): Promise<MetricResult> {
  const produce = PRODUCERS[def.key];
  const cur = reduceRows(def.kind, await produce(ctx, range));
  let previous: number | null = null;
  if (!def.snapshot) previous = reduceRows(def.kind, await produce(ctx, previousRange(range))).value;
  return {
    key: def.key,
    label: def.label,
    definition: def.definition,
    unit: def.unit,
    good: def.good,
    snapshot: !!def.snapshot,
    value: cur.value,
    previous,
    delta: delta(cur.value, previous),
    count: cur.count,
  };
}

export interface DrillFilter {
  dim: string;
  value: string;
}

export async function drill(ctx: Ctx, key: string, range: DateRange, filter: DrillFilter | null) {
  const def = METRIC_BY_KEY.get(key)!;
  let rows = await PRODUCERS[key](ctx, range);
  if (filter) rows = rows.filter((r) => (r.dims?.[filter.dim] ?? null) === filter.value);
  const sum = reduceRows(def.kind, rows);
  return { def, rows, summary: sum };
}

const tabMetrics = (ctx: Ctx, tab: AnalyticsTab, range: DateRange) =>
  Promise.all(metricsOfTab(tab).map((m) => computeMetric(ctx, m, range)));

// --- Tab qo'shimchalari ---

interface Breakdown {
  key: string;
  label: string;
  total: number;
  enrolled: number;
  lost: number;
  conversion: number | null;
}

function breakdown(d: LeadData, dim: string, labelOf: (k: string) => string, only?: (l: LeadData['leads'][number]) => boolean): Breakdown[] {
  const m = new Map<string, Breakdown>();
  for (const l of d.leads) {
    if (only && !only(l)) continue;
    const row = leadRow(d, l);
    const k = row.dims?.[dim];
    if (k === null || k === undefined) continue;
    const b = m.get(k) ?? { key: k, label: k === NONE ? "Ko'rsatilmagan" : labelOf(k), total: 0, enrolled: 0, lost: 0, conversion: null };
    b.total++;
    if (l.status === 'ENROLLED') b.enrolled++;
    if (l.status === 'LOST') b.lost++;
    m.set(k, b);
  }
  return [...m.values()].map((b) => ({ ...b, conversion: pct(b.enrolled, b.total) })).sort((a, b) => b.total - a.total);
}

export async function tabExtras(ctx: Ctx, tab: AnalyticsTab, range: DateRange, perms: { leads: boolean; finance: boolean; teachers: boolean }) {
  const g = pickGranularity(daysInRange(range));
  switch (tab) {
    case 'finance': {
      const [pay, other, exp, pr, ref] = await Promise.all([
        PRODUCERS.cash_payments(ctx, range),
        PRODUCERS.other_income(ctx, range),
        PRODUCERS.expenses(ctx, range),
        PRODUCERS.payroll(ctx, range),
        PRODUCERS.refunds(ctx, range),
      ]);
      const keys = new Set<string>();
      const series = [pay, other, exp, pr, ref].map((rows) => {
        const m = new Map(bucketize(rows, g).map((p) => [p.key, p.amount]));
        for (const k of m.keys()) keys.add(k);
        return m;
      });
      const points = [...keys].sort().map((k) => {
        const [a, b, c, d, e] = series.map((m) => m.get(k) ?? 0);
        return { key: k, payments: a, otherIncome: b, expenses: c, payroll: d, refunds: e, net: netCashFlow({ payments: a, otherIncome: b, refunds: e, expenses: c, payroll: d }) };
      });
      return { granularity: g, series: points };
    }
    case 'sales': {
      const d = await loadLeads(ctx, range);
      const funnel = d.stageOrder.map((id) => {
        const rows = d.leads.filter((l) => l.stageId === id);
        return { key: id, label: d.stages.get(id) ?? id, total: rows.length };
      });
      const noStage = d.leads.filter((l) => !l.stageId || !d.stages.has(l.stageId)).length;
      if (noStage) funnel.push({ key: NONE, label: "Bosqichsiz", total: noStage });
      return {
        funnel,
        bySource: breakdown(d, 'source', (k) => d.sources.get(k) ?? 'Boshqa'),
        byManager: breakdown(d, 'manager', (k) => d.users.get(k) ?? 'Xodim'),
        lostReasons: breakdown(d, 'reason', (k) => d.reasons.get(k) ?? 'Sabab', (l) => l.status === 'LOST'),
        byCampaign: breakdown(d, 'campaign', (k) => k),
      };
    }
    case 'education': {
      const [att, grades, missing, names] = await Promise.all([
        PRODUCERS.attendance_records(ctx, range),
        PRODUCERS.grade_avg(ctx, range),
        PRODUCERS.missing_attendance(ctx, range),
        loadTeacherNames(ctx),
      ]);
      const trend = bucketize(att, g).map((p) => ({ key: p.key, rate: pct(p.num, p.den), count: p.count }));
      const gradeTrend = bucketize(grades.map((r) => ({ ...r, amount: r.value ?? 0 })), g).map((p) => ({ key: p.key, avg: p.count ? Math.round((p.amount / p.count) * 10) / 10 : null, count: p.count }));
      const ids = new Set<string>();
      for (const r of [...att, ...grades, ...missing]) if (r.dims?.teacher) ids.add(r.dims.teacher);
      const teachers = [...ids].map((id) => {
        const a = att.filter((r) => r.dims?.teacher === id);
        const gr = grades.filter((r) => r.dims?.teacher === id);
        return {
          key: id,
          label: names.get(id) ?? "O'qituvchi",
          attendanceRate: pct(a.reduce((s, r) => s + (r.num ?? 0), 0), a.reduce((s, r) => s + (r.den ?? 0), 0)),
          records: a.length,
          avgGrade: gr.length ? Math.round((gr.reduce((s, r) => s + (r.value ?? 0), 0) / gr.length) * 10) / 10 : null,
          graded: gr.length,
          missing: missing.filter((r) => r.dims?.teacher === id).length,
        };
      }).sort((x, y) => y.records - x.records);
      return { granularity: g, attendanceTrend: trend, gradeTrend, teachers, threshold: FREQUENT_ABSENT_THRESHOLD };
    }
    case 'schedule': {
      const [sched, rooms, names] = await Promise.all([PRODUCERS.lessons_scheduled(ctx, range), roomRows(ctx, range), loadTeacherNames(ctx)]);
      const cal = await loadCal(ctx, range);
      const mins = new Map<string, { lessons: number; minutes: number }>();
      for (const o of cal.occurrences) {
        if (o.status !== 'SCHEDULED') continue;
        const e = mins.get(o.teacherId) ?? { lessons: 0, minutes: 0 };
        e.lessons++;
        e.minutes += minutesBetween(o.start, o.end);
        mins.set(o.teacherId, e);
      }
      return {
        teacherLoad: [...mins.entries()].map(([id, v]) => ({ key: id, label: names.get(id) ?? "O'qituvchi", lessons: v.lessons, hours: Math.round((v.minutes / 60) * 10) / 10 })).sort((a, b) => b.lessons - a.lessons),
        roomLoad: rooms.map((r) => ({ key: r.id, label: r.title, sub: r.sub, percent: pct(r.num ?? 0, r.den ?? 0) })),
        lessons: sched.length,
      };
    }
    case 'staff': {
      const out: Record<string, unknown> = {};
      const names = await loadTeacherNames(ctx);
      if (perms.leads) {
        const d = await loadLeads(ctx, range);
        out.managers = breakdown(d, 'manager', (k) => d.users.get(k) ?? 'Xodim');
      }
      if (perms.teachers) {
        const ex = (await tabExtras(ctx, 'education', range, perms)) as { teachers: unknown };
        out.teachers = ex.teachers;
      }
      if (perms.finance) {
        const rows = await PRODUCERS.staff_payments(ctx, range);
        const m = new Map<string, { count: number; amount: number }>();
        for (const r of rows) {
          const k = r.dims?.cashier ?? NONE;
          const e = m.get(k) ?? { count: 0, amount: 0 };
          e.count++;
          e.amount += r.amount ?? 0;
          m.set(k, e);
        }
        out.cashiers = [...m.entries()].map(([k, v]) => ({ key: k, label: k === NONE ? "Noma'lum" : names.get(k) ?? 'Xodim', ...v })).sort((a, b) => b.amount - a.amount);
      }
      return out;
    }
    default:
      return {};
  }
}

export { tabMetrics };
