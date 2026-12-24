/**
 * Ish haqi (stavkalar va oylik vedomost): bazaga murojaat qiluvchi qism.
 * Sof hisob-kitob (stavka tanlash, turlar bo'yicha hisoblash, yaxlitlash) `src/lib/salary.ts` da.
 *
 * Oy ko'rsatkichlari (guruh bo'yicha):
 * - O'quvchilar soni: hozir guruhda turgan va oy oxirigacha qo'shilgan o'quvchilar + shu oyda guruh
 *   bo'yicha avtomatik hisob (Charge: MONTHLY / LESSON / PACKAGE, ACTIVE) yozilgan o'quvchilar
 *   (guruhdan chiqqanlar ham shu yo'l bilan o'sha oy hisobida qoladi). Takrorlanmaydi.
 * - Tushum: shu oyga tegishli (periodStart shu oyda) guruhning ACTIVE hisoblari summasi − shu
 *   hisoblarning qaytarilgani (ChargeRefund). Ya'ni to'langan pul emas, hisoblangan (yechilgan) summa.
 * - Davomat: guruhning shu oydagi darslarida "Keldi" (PRESENT) va "Kechikdi" (LATE) belgilari.
 * - Guruh o'qituvchisi = hozirgi `Group.teacherId` (o'qituvchi almashsa, o'tgan oylar ham yangisiga).
 *
 * To'langan: SALARY xarajatlari (Expense) — `salaryMonth` shu oy; eski yozuvlarda (salaryMonth bo'sh)
 * `spentAt` oyi olinadi.
 */
import { expandGroup, isActiveOccurrence } from './group-schedule';
import { GROUP_SCHEDULE_SELECT, toExceptionLike, toScheduleGroup } from './group-schedule-service';
import { lessonPay, substitutePay } from './substitution';
import { prisma } from '@/lib/prisma';
import { localMonthString, monthRangeUtc, tashkentNow } from '@/lib/dates';
import { tashkentDayStart, tashkentYmd } from '@/lib/billing';
import * as S from '@/lib/salary';

export class SalaryError extends Error {
  status: number;
  extra?: Record<string, unknown>;
  constructor(message: string, status = 400, extra?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export function currentMonth(): string {
  return localMonthString(tashkentNow());
}

const rateSelect = {
  id: true,
  userId: true,
  type: true,
  amount: true,
  percent: true,
  groupId: true,
  courseId: true,
  minStudents: true,
  maxStudents: true,
  validFrom: true,
  validTo: true,
  note: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  group: { select: { id: true, name: true } },
  course: { select: { id: true, name: true } },
  user: { select: { id: true, fullName: true, role: true } },
} as const;

export type SalaryRateRow = Awaited<ReturnType<typeof loadRates>>[number];

async function loadRates(where: { centerId: string; userId?: string; month?: string; includeArchived?: boolean }) {
  return prisma.salaryRate.findMany({
    where: {
      centerId: where.centerId,
      ...(where.userId ? { userId: where.userId } : {}),
      ...(where.includeArchived ? {} : where.month ? {} : { archivedAt: null }),
      ...(where.month
        ? {
            validFrom: { lte: where.month },
            OR: [{ validTo: null }, { validTo: { gte: where.month } }],
          }
        : {}),
    },
    orderBy: [{ archivedAt: { sort: 'desc', nulls: 'first' } }, { validFrom: 'desc' }, { createdAt: 'desc' }],
    select: rateSelect,
  });
}

function rateView(r: SalaryRateRow) {
  return {
    ...r,
    summary: S.rateSummary(r),
    range: S.rangeSummary(r),
    typeLabel: S.isSalaryRateType(r.type) ? S.SALARY_RATE_LABELS[r.type] : r.type,
    scope: r.group ? `Guruh: ${r.group.name}` : r.course ? `Kurs: ${r.course.name}` : r.type === 'FIXED_MONTHLY' ? '—' : 'Barcha guruhlar',
  };
}

// ---------------------------------------------------------------------------
// Vedomost
// ---------------------------------------------------------------------------

interface GroupInfo {
  id: string;
  name: string;
  courseId: string | null;
  courseName: string | null;
  teacherId: string;
  isActive: boolean;
  createdAt: Date;
}

interface PayrollOptions {
  /** Faqat shu xodim (o'qituvchi o'zini ko'radi yoki tafsilot) */
  userId?: string;
}

async function basePayroll(centerId: string, month: string, opts: PayrollOptions = {}) {
  const { start, end } = monthRangeUtc(month);
  const firstDay = `${month}-01`;
  const lastDay = S.lastDayOfMonth(month);
  const only = opts.userId;

  const [rates, groupsRaw, expenses] = await Promise.all([
    loadRates({ centerId, userId: only, month }),
    prisma.group.findMany({
      where: { centerId, ...(only ? { teacherId: only } : {}) },
      select: {
        id: true,
        name: true,
        courseId: true,
        teacherId: true,
        isActive: true,
        createdAt: true,
        course: { select: { name: true } },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.expense.findMany({
      where: {
        centerId,
        category: 'SALARY',
        teacherId: only ? only : { not: null },
        OR: [{ salaryMonth: month }, { salaryMonth: null, spentAt: { gte: start, lt: end } }],
      },
      orderBy: { spentAt: 'desc' },
      select: { id: true, teacherId: true, title: true, amount: true, spentAt: true, salaryMonth: true },
    }),
  ]);

  const groups: GroupInfo[] = groupsRaw.map((g) => ({
    id: g.id,
    name: g.name,
    courseId: g.courseId,
    courseName: g.course?.name ?? null,
    teacherId: g.teacherId,
    isActive: g.isActive,
    createdAt: g.createdAt,
  }));
  const groupIds = groups.map((g) => g.id);

  const [lessons, charges, enrollments] = groupIds.length
    ? await Promise.all([
        prisma.lessonSession.findMany({
          where: { centerId, groupId: { in: groupIds }, lessonDate: { gte: firstDay, lte: lastDay } },
          select: {
            id: true,
            groupId: true,
            _count: { select: { attendances: { where: { status: { in: ['PRESENT', 'LATE'] } } } } },
          },
        }),
        prisma.charge.findMany({
          where: {
            centerId,
            groupId: { in: groupIds },
            status: 'ACTIVE',
            periodStart: { gte: firstDay, lte: lastDay },
          },
          select: {
            groupId: true,
            studentId: true,
            kind: true,
            amount: true,
            refunds: { select: { amount: true } },
          },
        }),
        prisma.groupStudent.findMany({
          where: { centerId, groupId: { in: groupIds }, joinedAt: { lt: end } },
          select: { groupId: true, studentId: true },
        }),
      ])
    : [[], [], []];

  const marks = new Map<string, number>();
  const lessonCount = new Map<string, number>();
  for (const l of lessons) {
    marks.set(l.groupId, (marks.get(l.groupId) ?? 0) + l._count.attendances);
    lessonCount.set(l.groupId, (lessonCount.get(l.groupId) ?? 0) + 1);
  }
  const revenue = new Map<string, number>();
  const students = new Map<string, Set<string>>();
  const addStudent = (groupId: string, studentId: string) => {
    let set = students.get(groupId);
    if (!set) students.set(groupId, (set = new Set()));
    set.add(studentId);
  };
  for (const c of charges) {
    if (!c.groupId) continue;
    const refunded = c.refunds.reduce((s, r) => s + r.amount, 0);
    revenue.set(c.groupId, (revenue.get(c.groupId) ?? 0) + c.amount - refunded);
    if (c.kind !== 'MANUAL') addStudent(c.groupId, c.studentId);
  }
  for (const e of enrollments) addStudent(e.groupId, e.studentId);

  // Guruh shu oy vedomostiga kiradimi: faol va oy oxirigacha yaratilgan, yoki oyda faoliyati bor
  const groupInMonth = (g: GroupInfo) =>
    (g.isActive && g.createdAt < end) || (lessonCount.get(g.id) ?? 0) > 0 || revenue.has(g.id);

  // Xodimlar: barcha faol o'qituvchilar + stavkasi yoki to'lovi bor har qanday xodim
  const userIds = new Set<string>();
  for (const r of rates) userIds.add(r.userId);
  for (const e of expenses) if (e.teacherId) userIds.add(e.teacherId);
  for (const g of groups) if (groupInMonth(g)) userIds.add(g.teacherId);
  const users = await prisma.user.findMany({
    where: {
      centerId,
      ...(only
        ? { id: only }
        : { OR: [{ id: { in: [...userIds] } }, { role: 'TEACHER', isActive: true }] }),
    },
    select: { id: true, fullName: true, phone: true, role: true, isActive: true },
    orderBy: { fullName: 'asc' },
  });

  const rows = users
    .filter((u) => S.isStaffRole(u.role))
    .map((u) => {
      const myRates = rates.filter((r) => r.userId === u.id);
      const myGroups = groups
        .filter((g) => g.teacherId === u.id && groupInMonth(g))
        .map((g) => ({
          id: g.id,
          name: g.name,
          courseId: g.courseId,
          courseName: g.courseName,
          isActive: g.isActive,
          lessons: lessonCount.get(g.id) ?? 0,
          studentCount: students.get(g.id)?.size ?? 0,
          revenue: revenue.get(g.id) ?? 0,
          attendanceMarks: marks.get(g.id) ?? 0,
        }));
      const calc = S.computeStaffPayroll({ month, rates: myRates, groups: myGroups });
      const payments = expenses.filter((e) => e.teacherId === u.id);
      const paid = payments.reduce((s, e) => s + e.amount, 0);
      return {
        userId: u.id,
        fullName: u.fullName,
        phone: u.phone,
        role: u.role,
        isActive: u.isActive,
        groups: calc.groups.map((g) => ({
          ...g,
          rate: g.rate ? { id: g.rate.id, type: g.rate.type, amount: g.rate.amount, summary: S.rateSummary(g.rate), range: S.rangeSummary(g.rate) } : null,
        })),
        fixed: calc.fixedRate
          ? { id: calc.fixedRate.id, amount: calc.fixedSum, summary: S.rateSummary(calc.fixedRate) }
          : null,
        groupsSum: calc.groupsSum,
        accrued: calc.accrued,
        paid,
        remainder: S.remainderOf(calc.accrued, paid),
        payments: payments.map((p) => ({ id: p.id, title: p.title, amount: p.amount, spentAt: p.spentAt, salaryMonth: p.salaryMonth })),
      };
    });

  const teachers = rows.filter((r) => r.role === 'TEACHER' && (r.isActive || r.accrued > 0 || r.paid > 0));
  const others = rows.filter((r) => r.role !== 'TEACHER' && (r.fixed || r.paid > 0 || r.accrued > 0));
  const all = [...teachers, ...others];
  const totals = {
    accrued: all.reduce((s, r) => s + r.accrued, 0),
    paid: all.reduce((s, r) => s + r.paid, 0),
    remainder: all.reduce((s, r) => s + r.remainder, 0),
  };
  return { month, monthLabel: S.monthLabel(month), teachers, others, totals };
}

export interface Adjustment {
  id: string;
  date: string;
  groupName: string;
  kind: 'ABSENCE' | 'SUBSTITUTE';
  excused: boolean;
  amount: number;
}

/** Tabel: oydagi o'rinbosarliklar va har biri bo'yicha pul hisobi */
export async function getAbsences(centerId: string, month: string, userId?: string) {
  const rows = await prisma.lessonException.findMany({
    where: {
      centerId,
      type: 'REPLACEMENT',
      absentTeacherId: { not: null },
      date: { gte: `${month}-01`, lte: S.lastDayOfMonth(month) },
      ...(userId ? { OR: [{ absentTeacherId: userId }, { teacherId: userId }] } : {}),
    },
    include: { group: { select: { name: true } } },
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
  });
  if (!rows.length) return [];

  const absentIds = [...new Set(rows.map((r) => r.absentTeacherId!))];
  const [sheets, groupRows, exceptions, holidays, users, sessions] = await Promise.all([
    Promise.all(absentIds.map((id) => basePayroll(centerId, month, { userId: id }))),
    prisma.group.findMany({ where: { centerId, teacherId: { in: absentIds } }, select: GROUP_SCHEDULE_SELECT }),
    prisma.lessonException.findMany({ where: { centerId } }),
    prisma.holiday.findMany({ where: { centerId } }),
    prisma.user.findMany({
      where: { centerId, id: { in: [...absentIds, ...rows.map((r) => r.teacherId!)] } },
      select: { id: true, fullName: true },
    }),
    prisma.lessonSession.findMany({
      where: { centerId, OR: rows.map((r) => ({ groupId: r.groupId, lessonDate: r.date })) },
      select: {
        groupId: true,
        lessonDate: true,
        _count: { select: { attendances: { where: { status: { in: ['PRESENT', 'LATE'] } } } } },
      },
    }),
  ]);
  const names = new Map(users.map((u) => [u.id, u.fullName]));
  const exLike = exceptions.map(toExceptionLike);
  const hol = holidays.map((h) => ({ date: h.date, name: h.name, branchId: h.branchId }));
  const lessonsOf = new Map(
    groupRows.map((g) => [
      g.id,
      expandGroup(toScheduleGroup(g), `${month}-01`, S.lastDayOfMonth(month), exLike, hol).filter(isActiveOccurrence).length,
    ])
  );
  const marks = new Map(sessions.map((s) => [`${s.groupId}|${s.lessonDate}`, s._count.attendances]));

  return rows.map((r) => {
    const absentId = r.absentTeacherId!;
    const sheet = sheets[absentIds.indexOf(absentId)];
    const row = [...sheet.teachers, ...sheet.others].find((x) => x.userId === absentId);
    const line = row?.groups.find((g) => g.id === r.groupId);
    const rate = line?.rate ? { type: line.rate.type, amount: line.rate.amount } : null;
    const pay = lessonPay({
      rate,
      groupSum: line?.sum ?? 0,
      marks: marks.get(`${r.groupId}|${r.date}`) ?? 0,
      groupLessons: lessonsOf.get(r.groupId) ?? 0,
      fixedSum: row?.fixed?.amount ?? 0,
      teacherLessons: groupRows.filter((g) => g.teacherId === absentId).reduce((n, g) => n + (lessonsOf.get(g.id) ?? 0), 0),
    });
    return {
      id: r.id,
      date: r.date,
      groupName: r.group.name,
      absentId,
      absentName: names.get(absentId) ?? '—',
      substituteId: r.teacherId!,
      substituteName: names.get(r.teacherId!) ?? '—',
      excused: r.absenceStatus === 'S',
      note: r.absenceNote,
      excusedAmount: r.excusedAmount,
      lessonPay: pay,
      substitutePay: substitutePay(pay),
    };
  });
}

/** Oylik vedomost: har bir o'qituvchi va qat'iy oylikli xodim uchun hisoblangan, to'langan, qoldiq (tabel bilan) */
export async function getPayroll(centerId: string, month: string, opts: PayrollOptions = {}) {
  const [sheet, absences] = await Promise.all([basePayroll(centerId, month, opts), getAbsences(centerId, month, opts.userId)]);
  const apply = (row: (typeof sheet.teachers)[number]) => {
    const adjustments: Adjustment[] = [];
    for (const a of absences) {
      const item = { id: a.id, date: a.date, groupName: a.groupName, excused: a.excused };
      if (a.absentId === row.userId) {
        adjustments.push({ ...item, kind: 'ABSENCE', amount: (a.excused ? (a.excusedAmount ?? 0) : 0) - a.lessonPay });
      }
      if (a.substituteId === row.userId) adjustments.push({ ...item, kind: 'SUBSTITUTE', amount: a.substitutePay });
    }
    const accrued = row.accrued + adjustments.reduce((s, x) => s + x.amount, 0);
    return { ...row, adjustments, accrued, remainder: S.remainderOf(accrued, row.paid) };
  };
  const teachers = sheet.teachers.map(apply);
  const others = sheet.others.map(apply);
  const all = [...teachers, ...others];
  const totals = {
    accrued: all.reduce((s, r) => s + r.accrued, 0),
    paid: all.reduce((s, r) => s + r.paid, 0),
    remainder: all.reduce((s, r) => s + r.remainder, 0),
  };
  return { ...sheet, teachers, others, totals };
}

export type PayrollRow = Awaited<ReturnType<typeof getPayroll>>['teachers'][number];

/** Bitta xodim tafsiloti: guruhlar bo'yicha hisob, to'lovlar, stavkalar */
export async function getPayrollDetail(centerId: string, userId: string, month: string) {
  const staff = await prisma.user.findFirst({
    where: { id: userId, centerId },
    select: { id: true, fullName: true, role: true },
  });
  if (!staff || !S.isStaffRole(staff.role)) return null;
  const sheet = await getPayroll(centerId, month, { userId });
  const row: PayrollRow | null = [...sheet.teachers, ...sheet.others][0] ?? null;
  const rates = (await loadRates({ centerId, userId, includeArchived: true })).map(rateView);
  return {
    month,
    monthLabel: sheet.monthLabel,
    staff,
    row: row ?? {
      userId: staff.id,
      fullName: staff.fullName,
      phone: null,
      role: staff.role,
      isActive: true,
      groups: [],
      fixed: null,
      groupsSum: 0,
      accrued: 0,
      paid: 0,
      remainder: 0,
      payments: [],
      adjustments: [],
    },
    rates,
  };
}

// ---------------------------------------------------------------------------
// To'lov
// ---------------------------------------------------------------------------

/**
 * Ish haqi to'lash: SALARY xarajati (Expense) yaratadi, `salaryMonth` = oy.
 * Qisman to'lov mumkin. Qoldiqdan ko'p to'lov (avans) faqat `confirmOverpay` bilan, aks holda 409.
 */
export async function paySalary(params: {
  centerId: string;
  actor: { id: string; branchId: string | null };
  userId: string;
  month: string;
  amount: number;
  paidOn?: string | null; // YYYY-MM-DD (Toshkent)
  note?: string | null;
  confirmOverpay?: boolean;
}) {
  const { centerId, actor, userId, month, amount } = params;
  const staff = await prisma.user.findFirst({
    where: { id: userId, centerId },
    select: { id: true, role: true, fullName: true, branchId: true },
  });
  if (!staff || !S.isStaffRole(staff.role)) throw new SalaryError('Xodim topilmadi', 404);

  const sheet = await getPayroll(centerId, month, { userId });
  const row = [...sheet.teachers, ...sheet.others][0];
  const accrued = row?.accrued ?? 0;
  const paid = row?.paid ?? 0;
  const remainder = S.remainderOf(accrued, paid);
  const check = S.checkSalaryPayment(remainder, amount);
  if (check.overpay && !params.confirmOverpay) {
    throw new SalaryError(
      `To'lov qoldiqdan ${check.excess.toLocaleString('ru-RU')} so'm ko'p (qoldiq: ${Math.max(0, remainder).toLocaleString('ru-RU')} so'm). Avans sifatida to'lash uchun tasdiqlang.`,
      409,
      { overpay: true, remainder, excess: check.excess }
    );
  }

  const today = tashkentYmd(new Date());
  const paidOn = params.paidOn && params.paidOn <= today ? params.paidOn : today;
  const spentAt = paidOn === today ? new Date() : new Date(tashkentDayStart(paidOn).getTime() + 12 * 3600_000);

  // Bir xil to'lov (xodim, oy, summa) shu kuni ikkinchi marta kiritilmasin
  const dayStart = tashkentDayStart(paidOn);
  const dayEnd = new Date(dayStart.getTime() + 24 * 3600_000);
  const same = await prisma.expense.findFirst({
    where: {
      centerId,
      category: 'SALARY',
      teacherId: userId,
      salaryMonth: month,
      amount,
      spentAt: { gte: dayStart, lt: dayEnd },
    },
    select: { id: true },
  });
  if (same) {
    throw new SalaryError(
      "Aynan shu ish haqi to'lovi shu kuni allaqachon kiritilgan. Xato bo'lsa, mavjud yozuvni o'chiring.",
      409
    );
  }

  const note = params.note?.trim();
  const title = `Ish haqi: ${S.monthLabel(month)}${note ? ` (${note})` : ''}`.slice(0, 200);
  const expense = await prisma.expense.create({
    data: {
      centerId,
      branchId: actor.branchId ?? staff.branchId ?? null,
      teacherId: userId,
      title,
      category: 'SALARY',
      amount,
      salaryMonth: month,
      spentAt,
    },
    select: { id: true, title: true, amount: true, spentAt: true, salaryMonth: true },
  });
  return { expense, accrued, paid: paid + amount, remainder: remainder - amount };
}

// ---------------------------------------------------------------------------
// Stavkalar
// ---------------------------------------------------------------------------

export async function listRates(centerId: string, opts: { userId?: string; includeArchived?: boolean } = {}) {
  return (await loadRates({ centerId, userId: opts.userId, includeArchived: opts.includeArchived })).map(rateView);
}

/** Stavka formasi uchun tanlovlar: xodimlar, guruhlar, kurslar */
export async function rateOptions(centerId: string) {
  const [staff, groups, courses] = await Promise.all([
    prisma.user.findMany({
      where: { centerId, isActive: true, role: { notIn: ['STUDENT', 'PARENT'] } },
      select: { id: true, fullName: true, role: true },
      orderBy: { fullName: 'asc' },
    }),
    prisma.group.findMany({
      where: { centerId },
      select: { id: true, name: true, teacherId: true, courseId: true, isActive: true },
      orderBy: { name: 'asc' },
    }),
    prisma.course.findMany({ where: { centerId }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
  ]);
  return { staff, groups, courses };
}

/** Bog'lanishlarni tekshiradi (xodim, guruh, kurs shu markazdan) va takrorni rad etadi */
async function validateRate(centerId: string, userId: string, data: S.RateInputData, exceptId?: string) {
  const staff = await prisma.user.findFirst({
    where: { id: userId, centerId },
    select: { id: true, role: true },
  });
  if (!staff || !S.isStaffRole(staff.role)) throw new SalaryError('Xodim topilmadi', 400);
  if (data.type !== 'FIXED_MONTHLY' && staff.role !== 'TEACHER') {
    throw new SalaryError("Guruhga bog'liq stavka faqat o'qituvchiga qo'yiladi. Boshqa xodimlar uchun \"Qat'iy oylik\" tanlang", 400);
  }
  if (data.groupId) {
    const g = await prisma.group.findFirst({
      where: { id: data.groupId, centerId },
      select: { teacherId: true },
    });
    if (!g) throw new SalaryError('Guruh topilmadi', 400);
    if (g.teacherId !== userId) throw new SalaryError("Bu guruh tanlangan o'qituvchiga biriktirilmagan", 400);
  }
  if (data.courseId) {
    const c = await prisma.course.findFirst({ where: { id: data.courseId, centerId }, select: { id: true } });
    if (!c) throw new SalaryError('Kurs topilmadi', 400);
  }
  const existing = await prisma.salaryRate.findMany({
    where: { centerId, userId, archivedAt: null, type: data.type, ...(exceptId ? { id: { not: exceptId } } : {}) },
  });
  if (existing.some((r) => S.sameRateTerms(r, data))) {
    throw new SalaryError("Aynan shu shartli stavka bu xodim uchun allaqachon mavjud", 409);
  }
}

export async function createRate(centerId: string, actorId: string, userId: string, data: S.RateInputData) {
  await validateRate(centerId, userId, data);
  const created = await prisma.salaryRate.create({
    data: { centerId, userId, createdById: actorId, ...data },
    select: rateSelect,
  });
  return rateView(created);
}

export async function updateRate(centerId: string, id: string, body: Record<string, unknown>) {
  const current = await prisma.salaryRate.findFirst({ where: { id, centerId } });
  if (!current) throw new SalaryError('Stavka topilmadi', 404);
  if (current.archivedAt) throw new SalaryError("Arxivlangan stavkani tahrirlab bo'lmaydi. Yangi stavka qo'shing", 400);
  const pick = (k: string, v: unknown) => (body[k] !== undefined ? body[k] : v);
  const parsed = S.parseRateInput({
    type: pick('type', current.type),
    amount: pick('amount', current.amount),
    percent: pick('percent', current.percent),
    groupId: pick('groupId', current.groupId),
    courseId: pick('courseId', current.courseId),
    minStudents: pick('minStudents', current.minStudents),
    maxStudents: pick('maxStudents', current.maxStudents),
    validFrom: pick('validFrom', current.validFrom),
    validTo: pick('validTo', current.validTo),
    note: pick('note', current.note),
  });
  if (!parsed.ok) throw new SalaryError(parsed.error, 400);
  await validateRate(centerId, current.userId, parsed.data, current.id);
  const updated = await prisma.salaryRate.update({
    where: { id: current.id },
    data: parsed.data,
    select: rateSelect,
  });
  return rateView(updated);
}

/** Arxivlash (o'chirilmaydi): joriy oydan boshlab qo'llanilmaydi, o'tgan oylar hisobi saqlanadi */
export async function archiveRate(centerId: string, id: string) {
  const current = await prisma.salaryRate.findFirst({ where: { id, centerId } });
  if (!current) throw new SalaryError('Stavka topilmadi', 404);
  if (current.archivedAt) throw new SalaryError('Stavka allaqachon arxivlangan', 409);
  const updated = await prisma.salaryRate.update({
    where: { id: current.id },
    data: { archivedAt: new Date(), validTo: S.archivedValidTo(current.validTo, currentMonth()) },
    select: rateSelect,
  });
  return rateView(updated);
}
