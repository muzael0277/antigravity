/**
 * O'quvchi balansi va avtomatik hisoblash: bazaga murojaat qiluvchi qism.
 * Sof hisob-kitob (proporsiya, yaxlitlash, narx ustuvorligi, qaytarish) `src/lib/billing.ts` da.
 *
 * Asosiy qoidalar:
 * - Har bir avtomatik hisobning `uniqueKey` i bor (DB unique). Ikki marta ishga tushirish
 *   hech qachon ikki marta hisoblamaydi.
 * - Hisoblar o'chirilmaydi: bekor qilish = status CANCELLED, qaytarish = ChargeRefund yozuvi.
 * - Qaytarishlar "reconcile" usulida: kerakli jami qaytarish hisoblanadi va mavjudidan farqi
 *   yangi yozuv sifatida qo'shiladi (muzlatish bekor qilinsa, manfiy yozuv).
 * - Hisoblar markazda avtomatik hisoblash boshlangan oydan (`Center.billingStartedAt`) oldingi
 *   davrlar uchun yozilmaydi; balansga ham shu vaqtdan keyingi to'lovlar kiradi.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { parseDays } from '@/lib/schedule';
import { localDateString, tashkentNow } from '@/lib/dates';
import * as B from '@/lib/billing';
import * as C from '@/lib/billing-cycles';
import { OPENING_DEFAULT_COMMENT, OPENING_KIND } from '@/lib/opening-debt';
import { affectsTuitionBalance } from '@/lib/payment-rules';
import { JOB_BILLING, runJob, type JobOutcome } from '@/lib/job-runs';

export type ChargeSource = 'ENROLL' | 'CRON' | 'BUTTON' | 'ATTENDANCE' | 'MANUAL' | 'IMPORT';

/**
 * Avtomatik hisoblash (tungi cron, guruhga qo'shilganda va davomat saqlanganda) faqat
 * BILLING_AUTO_CHARGE=1 bo'lganda ishlaydi. Beta davrida o'chiq. Qo'lda hisoblash
 * ("Muddati kelganlarni hisoblash" tugmasi va qo'lda hisob) har doim ishlaydi.
 */
export function autoChargingEnabled(): boolean {
  return process.env.BILLING_AUTO_CHARGE?.trim() === '1';
}

export function todayYmd(): string {
  return localDateString(tashkentNow());
}

const groupBillingSelect = {
  id: true,
  centerId: true,
  name: true,
  daysOfWeek: true,
  isActive: true,
  branchId: true,
  pricingType: true,
  price: true,
  packageLessons: true,
  billingCycle: true,
  cycleLength: true,
  billingDay: true,
  course: {
    select: {
      pricingType: true,
      monthlyFee: true,
      lessonPrice: true,
      packagePrice: true,
      packageLessons: true,
      billingCycle: true,
      cycleLength: true,
      billingDay: true,
    },
  },
} satisfies Prisma.GroupSelect;

type BillingGroup = Prisma.GroupGetPayload<{ select: typeof groupBillingSelect }>;

interface BillingEnrollment {
  id: string;
  studentId: string;
  groupId: string;
  joinedAt: Date;
}

type PriceRow = B.PersonalPrice & { studentId: string; groupId: string };

interface Ctx {
  centerId: string;
  today: string;
  startYmd: string;
  startMonth: string;
  billAbsent: boolean;
  source: ChargeSource;
  actorId: string | null;
  prices: Map<string, PriceRow[]>;
  freezes: Map<string, B.DateRange[]>;
  existingKeys: Set<string>;
  created: number;
  /** Phase 5: markaz siyosati va bayram kunlari (faqat qoida SKIP bo'lganda yuklanadi) */
  policy: C.BillingPolicy;
  holidayRows: { branchId: string | null; date: string }[];
  /** Oldindan ko'rish: hech narsa yozilmaydi, rejalashtirilgan hisoblar `planned` ga tushadi */
  dryRun: boolean;
  planned: PlannedCharge[];
}

export interface PlannedCharge {
  studentId: string;
  groupId: string;
  kind: string;
  period: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  amount: number;
  comment: string | null;
  priceSource: string | null;
}

const pairKey = (studentId: string, groupId: string) => `${studentId}:${groupId}`;
const LESSON_BACKFILL_DAYS = 62;
const MAX_MONTHS_BACK = 2;
const CYCLE_KEY_LOOKBACK_DAYS = 400;

function isUniqueViolation(e: unknown) {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
}

// ---------------------------------------------------------------------------
// Hisoblash boshlanishi
// ---------------------------------------------------------------------------

/** Markazda avtomatik hisoblash boshlangan vaqt; yo'q bo'lsa (create=true) hozir belgilanadi */
export async function billingStart(centerId: string, create = false): Promise<Date | null> {
  const c = await prisma.center.findUnique({
    where: { id: centerId },
    select: { billingStartedAt: true },
  });
  if (c?.billingStartedAt) return c.billingStartedAt;
  if (!create) return null;
  await prisma.center.updateMany({
    where: { id: centerId, billingStartedAt: null },
    data: { billingStartedAt: new Date() },
  });
  const again = await prisma.center.findUnique({
    where: { id: centerId },
    select: { billingStartedAt: true },
  });
  return again?.billingStartedAt ?? new Date();
}

async function loadCtx(
  centerId: string,
  opts: {
    source: ChargeSource;
    actorId?: string | null;
    studentIds?: string[];
    groupIds?: string[];
    enrollmentIds?: string[];
    dryRun?: boolean;
  }
): Promise<Ctx> {
  // Oldindan ko'rishda hisoblash boshlanishi belgilanmaydi (hech narsa yozilmaydi)
  const start = opts.dryRun ? ((await billingStart(centerId, false)) ?? new Date()) : (await billingStart(centerId, true))!;
  const center = await prisma.center.findUnique({
    where: { id: centerId },
    select: { billAbsentLessons: true, billingPolicy: true },
  });
  const policy = C.readPolicy(center?.billingPolicy);
  const today = todayYmd();
  const startYmd = B.tashkentYmd(start);
  const pairFilter = {
    centerId,
    ...(opts.studentIds ? { studentId: { in: opts.studentIds } } : {}),
    ...(opts.groupIds ? { groupId: { in: opts.groupIds } } : {}),
  };
  const currentMonth = B.monthOf(today);
  const firstMonth = B.addMonths(currentMonth, -MAX_MONTHS_BACK);
  const lessonFrom = B.addDays(today, -LESSON_BACKFILL_DAYS);

  const [prices, freezes, keys, holidayRows] = await Promise.all([
    prisma.studentPrice.findMany({ where: pairFilter }),
    prisma.groupFreeze.findMany({ where: { ...pairFilter, cancelledAt: null } }),
    prisma.charge.findMany({
      where: {
        ...pairFilter,
        uniqueKey: { not: null },
        OR: [
          { kind: 'MONTHLY', period: { gte: firstMonth } },
          { kind: 'LESSON', period: { gte: lessonFrom } },
          { kind: 'PERIOD', periodStart: { gte: B.addDays(today, -CYCLE_KEY_LOOKBACK_DAYS) } },
          ...(opts.enrollmentIds ? [{ kind: 'PACKAGE', enrollmentId: { in: opts.enrollmentIds } }] : [{ kind: 'PACKAGE' }]),
        ],
      },
      select: { uniqueKey: true },
    }),
    policy.holidayRule === 'SKIP'
      ? prisma.holiday.findMany({
          where: {
            centerId,
            date: { gte: B.addDays(today, -CYCLE_KEY_LOOKBACK_DAYS), lte: B.addDays(today, 400) },
          },
          select: { branchId: true, date: true },
        })
      : Promise.resolve([] as { branchId: string | null; date: string }[]),
  ]);

  const priceMap = new Map<string, PriceRow[]>();
  for (const p of prices) {
    const k = pairKey(p.studentId, p.groupId);
    priceMap.set(k, [...(priceMap.get(k) ?? []), p]);
  }
  const freezeMap = new Map<string, B.DateRange[]>();
  for (const f of freezes) {
    const k = pairKey(f.studentId, f.groupId);
    freezeMap.set(k, [...(freezeMap.get(k) ?? []), { fromDate: f.fromDate, toDate: f.toDate }]);
  }

  return {
    centerId,
    today,
    startYmd,
    startMonth: B.monthOf(startYmd),
    billAbsent: center?.billAbsentLessons ?? true,
    source: opts.source,
    actorId: opts.actorId ?? null,
    prices: priceMap,
    freezes: freezeMap,
    existingKeys: new Set(keys.map((k) => k.uniqueKey!)),
    created: 0,
    policy,
    holidayRows,
    dryRun: opts.dryRun ?? false,
    planned: [],
  };
}

/** Guruh filiali uchun bayram kunlari (qoida SKIP bo'lmasa null: hech narsa chiqarilmaydi) */
function holidaysFor(ctx: Ctx, group: { branchId: string }): Set<string> | null {
  if (ctx.policy.holidayRule !== 'SKIP' || ctx.holidayRows.length === 0) return null;
  return new Set(ctx.holidayRows.filter((h) => h.branchId === null || h.branchId === group.branchId).map((h) => h.date));
}

function pricingFor(ctx: Ctx, group: BillingGroup, studentId: string, date: string) {
  const personal = B.pickPersonalPrice(ctx.prices.get(pairKey(studentId, group.id)) ?? [], date);
  return B.resolvePricing({ course: group.course, group, personal });
}

async function createAutoCharge(
  ctx: Ctx,
  data: Omit<Prisma.ChargeUncheckedCreateInput, 'centerId' | 'source' | 'createdById'> & {
    uniqueKey: string;
  }
) {
  if (ctx.existingKeys.has(data.uniqueKey)) return null;
  if (ctx.dryRun) {
    ctx.existingKeys.add(data.uniqueKey);
    ctx.created++;
    ctx.planned.push({
      studentId: data.studentId,
      groupId: data.groupId ?? '',
      kind: data.kind,
      period: data.period ?? null,
      periodStart: data.periodStart ?? null,
      periodEnd: data.periodEnd ?? null,
      amount: data.amount,
      comment: data.comment ?? null,
      priceSource: data.priceSource ?? null,
    });
    return null;
  }
  try {
    // Hisob va (oldindan belgilangan muzlatish bo'lsa) uning qaytarishi bitta tranzaksiyada:
    // yarim yozilgan holat qolmaydi, xato bo'lsa hammasi bekor bo'ladi va keyingi urinishda qayta yoziladi.
    const hasFreeze =
      !!data.groupId && (ctx.freezes.get(pairKey(data.studentId, data.groupId))?.length ?? 0) > 0;
    const charge = await prisma.$transaction(async (tx) => {
      const created = await tx.charge.create({
        data: { ...data, centerId: ctx.centerId, source: ctx.source, createdById: ctx.actorId },
      });
      if (hasFreeze) await reconcileInTx(tx, created.id, ctx.actorId);
      return created;
    });
    ctx.existingKeys.add(data.uniqueKey);
    ctx.created++;
    return charge;
  } catch (e) {
    if (isUniqueViolation(e)) {
      ctx.existingKeys.add(data.uniqueKey);
      return null;
    }
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Oylik, paket va darsbay hisoblar
// ---------------------------------------------------------------------------

async function ensureMonthly(ctx: Ctx, enr: BillingEnrollment, group: BillingGroup, month: string) {
  if (month < ctx.startMonth) return;
  const joinYmd = B.tashkentYmd(enr.joinedAt);
  const first = B.monthStart(month);
  const last = B.monthEnd(month);
  if (joinYmd > last) return;
  const key = B.chargeKeys.monthly(enr.id, month);
  if (ctx.existingKeys.has(key)) return;

  const pricing = pricingFor(ctx, group, enr.studentId, joinYmd > first ? joinYmd : first);
  if (pricing.pricingType !== 'MONTHLY') return;
  const r = B.proratedMonthly(pricing.unitPrice, month, joinYmd, parseDays(group.daysOfWeek), holidaysFor(ctx, group));
  const firstRule = C.applyFirstPeriodToMonth(r, pricing.unitPrice, ctx.policy.firstPeriod);
  if (firstRule.amount <= 0) return;
  // Avval davr (PERIOD) hisobi bilan qoplangan oy qayta hisoblanmaydi
  if ((await overlappingCharges(enr.id, ['PERIOD'], r.periodStart, last)) > 0) return;

  await createAutoCharge(ctx, {
    studentId: enr.studentId,
    groupId: group.id,
    enrollmentId: enr.id,
    kind: 'MONTHLY',
    period: month,
    periodStart: r.periodStart,
    periodEnd: last,
    unitPrice: pricing.unitPrice,
    unitCount: r.monthDays,
    lessonsCount: r.coveredDays,
    priceSource: pricing.source,
    amount: firstRule.amount,
    comment: r.full
      ? null
      : ctx.policy.firstPeriod === 'FULL'
        ? "To'liq narx (oy o'rtasidan qo'shilgan)"
        : `${r.coveredDays}/${r.monthDays} dars (oy o'rtasidan)`,
    uniqueKey: key,
  });
}

/**
 * Davr turi almashtirilganda (kalendar oy <-> davr) bir kun ikki marta hisoblanmasligi uchun:
 * berilgan oraliq bilan kesishadigan faol oylik/davr hisoblari. Bor bo'lsa, yangi hisob yozilmaydi.
 */
async function overlappingCharges(
  enrollmentId: string,
  kinds: ('MONTHLY' | 'PERIOD')[],
  start: string,
  end: string
): Promise<number> {
  return prisma.charge.count({
    where: {
      enrollmentId,
      kind: { in: kinds },
      status: 'ACTIVE',
      periodStart: { lte: end },
      periodEnd: { gte: start },
    },
  });
}

/** Davr hisoblari: bir necha oy, chorak, yil, har N kun (kalendar oydan tashqari) */
async function ensureCycles(ctx: Ctx, enr: BillingEnrollment, group: BillingGroup, config: C.CycleConfig) {
  const joinYmd = B.tashkentYmd(enr.joinedAt);
  const notBefore = ctx.startYmd > B.addDays(ctx.today, -62) ? ctx.startYmd : B.addDays(ctx.today, -62);
  const windows = C.dueWindows(joinYmd, config, ctx.today, notBefore);
  if (windows.length === 0) return;
  const weekdays = parseDays(group.daysOfWeek);
  const holidays = holidaysFor(ctx, group);
  for (const w of windows) {
    const key = B.chargeKeys.cycle(enr.id, w.start);
    if (ctx.existingKeys.has(key)) continue;
    const pricing = pricingFor(ctx, group, enr.studentId, w.start);
    if (pricing.pricingType !== 'MONTHLY') return;
    const r = C.cycleAmount(pricing.unitPrice, joinYmd, config, w, weekdays, {
      firstPeriod: ctx.policy.firstPeriod,
      holidays,
    });
    if (r.amount <= 0) continue;
    if ((await overlappingCharges(enr.id, ['MONTHLY', 'PERIOD'], w.start, w.end)) > 0) continue;
    await createAutoCharge(ctx, {
      studentId: enr.studentId,
      groupId: group.id,
      enrollmentId: enr.id,
      kind: 'PERIOD',
      period: w.start,
      periodStart: w.start,
      periodEnd: w.end,
      unitPrice: pricing.unitPrice,
      unitCount: r.unitCount,
      lessonsCount: r.lessons,
      priceSource: pricing.source,
      amount: r.amount,
      comment: r.full
        ? `${C.describeCycle(config)}: ${w.start} — ${w.end}`
        : `Qisqa muddat ${w.start} — ${w.end}: ${r.lessons}/${r.unitCount} dars`,
      uniqueKey: key,
    });
  }
}

/** Paket uchun ishlatilgan (o'tilgan) darslar soni */
async function consumedLessons(params: {
  groupId: string;
  studentId: string;
  from: string;
  to?: string | null;
  freezes: B.DateRange[];
  billAbsent: boolean;
  excusedBilled?: boolean;
  db?: Prisma.TransactionClient;
}): Promise<number> {
  const db = params.db ?? prisma;
  const lessons = await db.lessonSession.findMany({
    where: {
      groupId: params.groupId,
      lessonDate: { gte: params.from, ...(params.to ? { lte: params.to } : {}) },
    },
    select: {
      lessonDate: true,
      attendances: { where: { studentId: params.studentId }, select: { status: true, excused: true } },
    },
  });
  const excusedBilled = params.excusedBilled ?? false;
  return lessons.filter((l) => {
    if (B.isFrozen(l.lessonDate, params.freezes)) return false;
    const att = l.attendances[0];
    // Uzrli sabab bilan kelmagan dars (standart) ishlatilgan dars hisoblanmaydi
    if (att?.status === 'ABSENT' && att.excused && !excusedBilled) return false;
    if (params.billAbsent) return true;
    return !!att && C.shouldBillAttendanceWithRules(att.status, { billAbsent: false, excused: att.excused, excusedBilled });
  }).length;
}

async function ensurePackages(ctx: Ctx, enr: BillingEnrollment, group: BillingGroup) {
  const joinYmd = B.tashkentYmd(enr.joinedAt);
  const pricing = pricingFor(ctx, group, enr.studentId, ctx.today > joinYmd ? ctx.today : joinYmd);
  if (pricing.pricingType !== 'PACKAGE') return;
  const perPackage = pricing.packageLessons ?? 0;
  if (perPackage <= 0 || pricing.unitPrice <= 0) return;

  const consumed = await consumedLessons({
    groupId: group.id,
    studentId: enr.studentId,
    from: joinYmd,
    freezes: ctx.freezes.get(pairKey(enr.studentId, group.id)) ?? [],
    billAbsent: ctx.billAbsent,
    excusedBilled: ctx.policy.excusedBilled,
  });
  const needed = B.packagesNeeded(consumed, perPackage);
  for (let n = 1; n <= needed; n++) {
    const key = B.chargeKeys.package(enr.id, n);
    if (ctx.existingKeys.has(key)) continue;
    await createAutoCharge(ctx, {
      studentId: enr.studentId,
      groupId: group.id,
      enrollmentId: enr.id,
      kind: 'PACKAGE',
      period: B.packagePeriod(n),
      periodStart: n === 1 ? joinYmd : ctx.today,
      unitPrice: pricing.unitPrice,
      unitCount: perPackage,
      priceSource: pricing.source,
      amount: pricing.unitPrice,
      comment: `${n}-paket: ${perPackage} ta dars`,
      uniqueKey: key,
    });
  }
}

async function syncLesson(
  ctx: Ctx,
  enr: BillingEnrollment,
  group: BillingGroup,
  lessonDate: string,
  status: string | null,
  excused = false
) {
  const joinYmd = B.tashkentYmd(enr.joinedAt);
  if (lessonDate < joinYmd || lessonDate < ctx.startYmd) return;
  const pricing = pricingFor(ctx, group, enr.studentId, lessonDate);
  if (pricing.pricingType !== 'PER_LESSON') return;

  const key = B.chargeKeys.lesson(enr.studentId, group.id, lessonDate);
  const frozen = B.isFrozen(lessonDate, ctx.freezes.get(pairKey(enr.studentId, group.id)) ?? []);
  const bill =
    !!status &&
    !frozen &&
    C.shouldBillAttendanceWithRules(status, {
      billAbsent: ctx.billAbsent,
      excused,
      excusedBilled: ctx.policy.excusedBilled,
    });

  if (bill && ctx.existingKeys.has(key) && ctx.source !== 'ATTENDANCE') return; // tezkor yo'l (cron)
  const existing = ctx.existingKeys.has(key)
    ? await prisma.charge.findUnique({ where: { uniqueKey: key } })
    : null;

  if (bill) {
    if (!existing) {
      if (pricing.unitPrice <= 0) return;
      await createAutoCharge(ctx, {
        studentId: enr.studentId,
        groupId: group.id,
        enrollmentId: enr.id,
        kind: 'LESSON',
        period: lessonDate,
        periodStart: lessonDate,
        periodEnd: lessonDate,
        unitPrice: pricing.unitPrice,
        unitCount: 1,
        lessonsCount: 1,
        priceSource: pricing.source,
        amount: pricing.unitPrice,
        uniqueKey: key,
      });
    } else if (ctx.dryRun) {
      return;
    } else if (existing.status === 'CANCELLED' && !existing.cancelledById) {
      // Davomat o'zgarishi sababli avtomatik bekor qilingan hisob qayta tiklanadi
      await prisma.charge.update({
        where: { id: existing.id },
        data: { status: 'ACTIVE', cancelledAt: null, comment: null },
      });
    }
  } else if (!ctx.dryRun && !frozen && existing && existing.status === 'ACTIVE' && existing.source === 'ATTENDANCE') {
    // Kelmadi va markaz kelmagan darsni hisoblamaydi: avtomatik bekor qilinadi (tarix saqlanadi)
    await prisma.charge.update({
      where: { id: existing.id },
      data: { status: 'CANCELLED', cancelledAt: new Date(), comment: "Davomat o'zgardi: dars hisoblanmaydi" },
    });
  }
}

async function syncEnrollment(ctx: Ctx, enr: BillingEnrollment, group: BillingGroup) {
  const type = group.pricingType ?? group.course.pricingType;
  if (type === 'MONTHLY') {
    const cycle = C.resolveCycle(group.course, group);
    if (C.cycleSpec(cycle)) {
      await ensureCycles(ctx, enr, group, cycle);
      return;
    }
    const joinMonth = B.monthOf(B.tashkentYmd(enr.joinedAt));
    const current = B.monthOf(ctx.today);
    const bound = B.addMonths(current, -MAX_MONTHS_BACK);
    let from = joinMonth > ctx.startMonth ? joinMonth : ctx.startMonth;
    if (from < bound) from = bound;
    for (const month of B.monthsBetween(from, current)) {
      await ensureMonthly(ctx, enr, group, month);
    }
  } else if (type === 'PACKAGE') {
    await ensurePackages(ctx, enr, group);
  } else if (type === 'PER_LESSON') {
    const joinYmd = B.tashkentYmd(enr.joinedAt);
    let from = B.addDays(ctx.today, -LESSON_BACKFILL_DAYS);
    if (joinYmd > from) from = joinYmd;
    if (ctx.startYmd > from) from = ctx.startYmd;
    const records = await prisma.attendance.findMany({
      where: {
        centerId: ctx.centerId,
        studentId: enr.studentId,
        lesson: { groupId: group.id, lessonDate: { gte: from, lte: ctx.today } },
      },
      select: { status: true, excused: true, lesson: { select: { lessonDate: true } } },
    });
    for (const r of records) {
      await syncLesson(ctx, enr, group, r.lesson.lessonDate, r.status, r.excused);
    }
  }
}

// ---------------------------------------------------------------------------
// Ochiq funksiyalar: hisoblash
// ---------------------------------------------------------------------------

export interface DueChargesResult {
  created: number;
  enrollments: number;
  failed: number;
  /** Birinchi xatolar (ko'pi bilan 20 ta): a'zolik identifikatori va xabar */
  errors: { ref: string; message: string }[];
}

const MAX_ERRORS = 20;

async function loadDueEnrollments(centerId: string) {
  const enrollments = await prisma.groupStudent.findMany({
    where: { centerId, group: { isActive: true }, student: { isActive: true } },
    select: { id: true, studentId: true, groupId: true, joinedAt: true },
  });
  if (enrollments.length === 0) return { enrollments, byId: new Map<string, BillingGroup>() };
  const groups = await prisma.group.findMany({
    where: { centerId, id: { in: [...new Set(enrollments.map((e) => e.groupId))] } },
    select: groupBillingSelect,
  });
  return { enrollments, byId: new Map(groups.map((g) => [g.id, g])) };
}

async function syncAll(ctx: Ctx, enrollments: BillingEnrollment[], byId: Map<string, BillingGroup>) {
  const errors: { ref: string; message: string }[] = [];
  let failed = 0;
  for (const enr of enrollments) {
    const group = byId.get(enr.groupId);
    if (!group) continue;
    try {
      await syncEnrollment(ctx, enr, group);
    } catch (e) {
      failed++;
      console.error('Billing sync error:', enr.id, e);
      if (errors.length < MAX_ERRORS) {
        errors.push({ ref: enr.id, message: e instanceof Error ? e.message.slice(0, 300) : 'Noma\'lum xato' });
      }
    }
  }
  return { failed, errors };
}

/**
 * Markaz uchun muddati kelgan barcha hisoblarni yozadi (cron va "Muddati kelganlarni hisoblash").
 * Idempotent: qayta ishga tushirilsa, yangi hisob yaratmaydi. Bitta a'zolikdagi xato boshqalarni to'xtatmaydi:
 * u `failed` va `errors` da qaytariladi (fon ishlari monitoringida ko'rinadi, qayta urinish xavfsiz).
 */
export async function runDueCharges(
  centerId: string,
  source: 'CRON' | 'BUTTON',
  actorId: string | null = null
): Promise<DueChargesResult> {
  const { enrollments, byId } = await loadDueEnrollments(centerId);
  if (enrollments.length === 0) return { created: 0, enrollments: 0, failed: 0, errors: [] };
  const ctx = await loadCtx(centerId, { source, actorId });
  const { failed, errors } = await syncAll(ctx, enrollments, byId);
  return { created: ctx.created, enrollments: enrollments.length, failed, errors };
}

export interface ChargePreviewRow extends PlannedCharge {
  studentName: string;
  studentCode: string | null;
  groupName: string;
  dueDate: string | null;
}

export interface ChargePreview {
  count: number;
  total: number;
  enrollments: number;
  failed: number;
  graceDays: number;
  byKind: { kind: string; count: number; total: number }[];
  rows: ChargePreviewRow[];
  truncated: boolean;
}

const PREVIEW_ROWS = 500;

/**
 * Oldindan ko'rish: `runDueCharges` bilan AYNAN bir xil mantiq (bitta kod yo'li), lekin hech narsa yozilmaydi.
 * Shu sababli ko'rsatilgan ro'yxat keyin "hisoblash" bosilganda yoziladigan hisoblar bilan bir xil.
 */
export async function previewDueCharges(centerId: string): Promise<ChargePreview> {
  const { enrollments, byId } = await loadDueEnrollments(centerId);
  const empty: ChargePreview = {
    count: 0, total: 0, enrollments: 0, failed: 0, graceDays: 0, byKind: [], rows: [], truncated: false,
  };
  if (enrollments.length === 0) return empty;
  const ctx = await loadCtx(centerId, { source: 'BUTTON', dryRun: true });
  const { failed } = await syncAll(ctx, enrollments, byId);

  const students = await prisma.user.findMany({
    where: { centerId, id: { in: [...new Set(ctx.planned.map((p) => p.studentId))] } },
    select: { id: true, fullName: true, studentCode: true },
  });
  const sMap = new Map(students.map((u) => [u.id, u]));
  const gMap = new Map([...byId.values()].map((g) => [g.id, g.name]));
  const rows: ChargePreviewRow[] = ctx.planned
    .map((p) => ({
      ...p,
      studentName: sMap.get(p.studentId)?.fullName ?? '—',
      studentCode: sMap.get(p.studentId)?.studentCode ?? null,
      groupName: gMap.get(p.groupId) ?? '—',
      dueDate: p.periodStart ? C.dueDate(p.periodStart, ctx.policy.graceDays) : null,
    }))
    .sort((a, b) => a.studentName.localeCompare(b.studentName, 'uz') || a.groupName.localeCompare(b.groupName, 'uz'));
  const kinds = new Map<string, { count: number; total: number }>();
  for (const r of rows) {
    const k = kinds.get(r.kind) ?? { count: 0, total: 0 };
    k.count++;
    k.total += r.amount;
    kinds.set(r.kind, k);
  }
  return {
    count: rows.length,
    total: rows.reduce((n, r) => n + r.amount, 0),
    enrollments: enrollments.length,
    failed,
    graceDays: ctx.policy.graceDays,
    byKind: [...kinds.entries()].map(([kind, v]) => ({ kind, ...v })),
    rows: rows.slice(0, PREVIEW_ROWS),
    truncated: rows.length > PREVIEW_ROWS,
  };
}

/** Barcha markazlar uchun (cron): har bir markaz alohida fon ishi sifatida qayd etiladi */
export async function runDueChargesAllCenters() {
  const centers = await prisma.center.findMany({
    where: { groupStudents: { some: {} } },
    select: { id: true },
  });
  const results: { centerId: string; created: number; failed: number; error?: string }[] = [];
  for (const c of centers) {
    try {
      const r = await runJob({ name: JOB_BILLING, centerId: c.id, trigger: 'CRON' }, () => chargesJobBody(c.id, 'CRON', null));
      results.push({ centerId: c.id, created: Number(r.detail?.created ?? 0), failed: r.failed });
    } catch (e) {
      console.error('Cron charges error:', c.id, e);
      results.push({ centerId: c.id, created: 0, failed: 0, error: 'xato' });
    }
  }
  return results;
}

/** Hisoblash ishi tanasi: `runJob` ga beriladi (cron, tugma va qayta urinish bir xil) */
export async function chargesJobBody(centerId: string, source: 'CRON' | 'BUTTON', actorId: string | null): Promise<JobOutcome> {
  const r = await runDueCharges(centerId, source, actorId);
  return { processed: r.enrollments, failed: r.failed, errors: r.errors, detail: { created: r.created } };
}

/** Bitta a'zolik uchun hisoblar (guruhga qo'shilganda) */
async function syncOneEnrollment(
  centerId: string,
  enr: BillingEnrollment,
  source: ChargeSource,
  actorId: string | null
) {
  const group = await prisma.group.findFirst({
    where: { id: enr.groupId, centerId },
    select: groupBillingSelect,
  });
  if (!group || !group.isActive) return 0;
  const ctx = await loadCtx(centerId, {
    source,
    actorId,
    studentIds: [enr.studentId],
    groupIds: [enr.groupId],
    enrollmentIds: [enr.id],
  });
  await syncEnrollment(ctx, enr, group);
  return ctx.created;
}

/** Davomat saqlanganda: darsbay va paket hisoblari */
export async function onAttendanceSaved(
  centerId: string,
  groupId: string,
  lessonDate: string,
  records: { studentId: string; status: string; excused?: boolean }[]
) {
  if (!autoChargingEnabled()) return;
  const group = await prisma.group.findFirst({
    where: { id: groupId, centerId },
    select: groupBillingSelect,
  });
  if (!group) return;
  const type = group.pricingType ?? group.course.pricingType;
  if (type === 'MONTHLY' || records.length === 0) return;

  const studentIds = records.map((r) => r.studentId);
  const enrollments = await prisma.groupStudent.findMany({
    where: { centerId, groupId, studentId: { in: studentIds } },
    select: { id: true, studentId: true, groupId: true, joinedAt: true },
  });
  const ctx = await loadCtx(centerId, {
    source: 'ATTENDANCE',
    studentIds,
    groupIds: [groupId],
    enrollmentIds: enrollments.map((e) => e.id),
  });
  const byStudent = new Map(enrollments.map((e) => [e.studentId, e]));
  for (const r of records) {
    const enr = byStudent.get(r.studentId);
    if (!enr) continue;
    if (type === 'PER_LESSON') await syncLesson(ctx, enr, group, lessonDate, r.status, r.excused ?? false);
    else await ensurePackages(ctx, enr, group);
  }
}

// ---------------------------------------------------------------------------
// Qaytarish (reconcile)
// ---------------------------------------------------------------------------

/**
 * Hisob bo'yicha kerakli qaytarishni hisoblab, farqini yozadi. Qator qulflanadi (FOR UPDATE),
 * shuning uchun bir vaqtda ikki marta chaqirilsa ham ikki marta qaytarilmaydi.
 */
export async function reconcileCharge(chargeId: string, actorId: string | null = null) {
  await prisma.$transaction((tx) => reconcileInTx(tx, chargeId, actorId));
}

/** `reconcileCharge` ning asosi: tashqi tranzaksiya ichida chaqiriladi (hisob yaratish bilan birga atomik) */
async function reconcileInTx(tx: Prisma.TransactionClient, chargeId: string, actorId: string | null) {
  {
    await tx.$queryRaw`SELECT id FROM charges WHERE id = ${chargeId} FOR UPDATE`;
    const charge = await tx.charge.findUnique({
      where: { id: chargeId },
      include: { refunds: { select: { amount: true, reason: true } } },
    });
    if (!charge || charge.status !== 'ACTIVE' || !charge.groupId) return;
    if (!['MONTHLY', 'PERIOD', 'LESSON', 'PACKAGE'].includes(charge.kind)) return;

    const [group, freezeRows, center] = await Promise.all([
      tx.group.findUnique({ where: { id: charge.groupId }, select: { daysOfWeek: true, branchId: true } }),
      tx.groupFreeze.findMany({
        where: {
          centerId: charge.centerId,
          studentId: charge.studentId,
          groupId: charge.groupId,
          cancelledAt: null,
        },
        select: { fromDate: true, toDate: true },
      }),
      tx.center.findUnique({ where: { id: charge.centerId }, select: { billAbsentLessons: true, billingPolicy: true } }),
    ]);
    if (!group) return;
    const policy = C.readPolicy(center?.billingPolicy);

    let target: B.RefundTarget = { FREEZE: { amount: 0, lessons: 0 }, LEAVE: { amount: 0, lessons: 0 } };
    if (charge.kind === 'PACKAGE') {
      if (charge.endDate && charge.enrollmentId) {
        const packages = await tx.charge.findMany({
          where: { enrollmentId: charge.enrollmentId, kind: 'PACKAGE', status: 'ACTIVE' },
          select: { id: true, periodStart: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
        });
        const last = packages[packages.length - 1];
        if (last?.id === charge.id && packages[0]?.periodStart) {
          const consumed = await consumedLessons({
            groupId: charge.groupId,
            studentId: charge.studentId,
            from: packages[0].periodStart,
            to: charge.endDate,
            freezes: freezeRows,
            billAbsent: center?.billAbsentLessons ?? true,
            excusedBilled: policy.excusedBilled,
            db: tx,
          });
          target.LEAVE = B.packageLeaveRefund(
            charge.unitPrice ?? charge.amount,
            charge.unitCount ?? 0,
            packages.length,
            consumed
          );
          target.LEAVE.amount = Math.min(target.LEAVE.amount, charge.amount);
        }
      }
    } else {
      let holidays: Set<string> | null = null;
      if (policy.holidayRule === 'SKIP' && charge.periodStart && charge.periodEnd) {
        const rows = await tx.holiday.findMany({
          where: {
            centerId: charge.centerId,
            date: { gte: charge.periodStart, lte: charge.periodEnd },
            OR: [{ branchId: null }, { branchId: group.branchId }],
          },
          select: { date: true },
        });
        holidays = new Set(rows.map((h) => h.date));
      }
      target = B.refundTarget(charge, parseDays(group.daysOfWeek), freezeRows, holidays);
    }

    for (const reason of ['FREEZE', 'LEAVE'] as const) {
      const already = charge.refunds
        .filter((r) => r.reason === reason)
        .reduce((s, r) => s + r.amount, 0);
      const delta = target[reason].amount - already;
      if (delta === 0) continue;
      await tx.chargeRefund.create({
        data: {
          centerId: charge.centerId,
          chargeId: charge.id,
          studentId: charge.studentId,
          amount: delta,
          reason,
          lessonsCount: target[reason].lessons,
          comment:
            delta < 0
              ? 'Oldingi qaytarish tuzatildi'
              : reason === 'FREEZE'
                ? `${target[reason].lessons} ta dars muzlatilgan`
                : `${target[reason].lessons} ta dars chiqishdan keyin`,
          createdById: actorId,
        },
      });
    }
  }
}

async function reconcileStudentGroup(
  centerId: string,
  studentId: string,
  groupId: string,
  actorId: string | null,
  range?: B.DateRange
) {
  const charges = await prisma.charge.findMany({
    where: {
      centerId,
      studentId,
      groupId,
      status: 'ACTIVE',
      kind: { in: ['MONTHLY', 'PERIOD', 'LESSON', 'PACKAGE'] },
    },
    select: { id: true, kind: true, periodStart: true, periodEnd: true },
  });
  for (const c of charges) {
    if (range && c.kind !== 'PACKAGE' && c.periodStart && c.periodEnd) {
      if (c.periodEnd < range.fromDate || c.periodStart > range.toDate) continue;
    }
    await reconcileCharge(c.id, actorId);
  }
}

// ---------------------------------------------------------------------------
// Guruhga qo'shish, chiqarish, ko'chirish, muzlatish
// ---------------------------------------------------------------------------

export class BillingError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** O'quvchini guruhga qo'shadi va boshlang'ich hisobni yozadi (oylik: oy oxirigacha proporsional) */
export async function enrollStudent(params: {
  centerId: string;
  groupId: string;
  studentId: string;
  startDate: string;
  actorId: string | null;
}) {
  const { centerId, groupId, studentId, startDate, actorId } = params;
  const today = todayYmd();
  const enrollment = await prisma.groupStudent.create({
    data: {
      centerId,
      groupId,
      studentId,
      joinedAt: startDate === today ? new Date() : B.tashkentDayStart(startDate),
    },
    include: { student: { select: { id: true, fullName: true, phone: true } } },
  });
  let charged = 0;
  if (!autoChargingEnabled()) return { enrollment, charged };
  try {
    charged = await syncOneEnrollment(centerId, enrollment, 'ENROLL', actorId);
  } catch (e) {
    // Hisob keyingi avtomatik ishga tushirishda (cron) yoziladi
    console.error('Enroll billing error:', e);
  }
  return { enrollment, charged };
}

/**
 * Guruhdan chiqarish: `lastDay` dan keyingi dars kunlari qaytariladi, a'zolik o'chiriladi
 * (hisoblar va qaytarishlar tarixda qoladi).
 */
export async function leaveGroup(params: {
  centerId: string;
  groupId: string;
  studentId: string;
  lastDay: string;
  actorId: string | null;
}) {
  const { centerId, groupId, studentId, lastDay, actorId } = params;
  const enrollment = await prisma.groupStudent.findFirst({
    where: { centerId, groupId, studentId },
    select: { id: true },
  });
  if (!enrollment) throw new BillingError("O'quvchi bu guruhda emas", 404);

  const charges = await prisma.charge.findMany({
    where: {
      centerId,
      studentId,
      groupId,
      status: 'ACTIVE',
      OR: [
        { enrollmentId: enrollment.id, kind: { in: ['MONTHLY', 'PERIOD', 'PACKAGE'] } },
        { kind: 'LESSON', period: { gt: lastDay } },
      ],
    },
    select: { id: true, kind: true, periodEnd: true, endDate: true },
  });
  for (const c of charges) {
    if ((c.kind === 'MONTHLY' || c.kind === 'PERIOD') && c.periodEnd && c.periodEnd <= lastDay) continue;
    if (c.endDate && c.endDate <= lastDay) continue;
    await prisma.charge.update({ where: { id: c.id }, data: { endDate: lastDay } });
    await reconcileCharge(c.id, actorId);
  }
  await prisma.groupStudent.delete({ where: { id: enrollment.id } });
}

/** Boshqa guruhga ko'chirish: `date` yangi guruhdagi birinchi kun (eski guruhda shu kundan qaytariladi) */
export async function transferStudent(params: {
  centerId: string;
  fromGroupId: string;
  toGroupId: string;
  studentId: string;
  date: string;
  actorId: string | null;
}) {
  const { centerId, fromGroupId, toGroupId, studentId, date, actorId } = params;
  if (fromGroupId === toGroupId) throw new BillingError('Boshqa guruhni tanlang');
  const [target, already] = await Promise.all([
    prisma.group.findFirst({ where: { id: toGroupId, centerId }, select: { id: true, isActive: true } }),
    prisma.groupStudent.findFirst({ where: { centerId, groupId: toGroupId, studentId }, select: { id: true } }),
  ]);
  if (!target) throw new BillingError('Yangi guruh topilmadi', 404);
  if (!target.isActive) throw new BillingError('Yangi guruh arxivda');
  if (already) throw new BillingError("Bu o'quvchi allaqachon yangi guruhda", 409);
  await leaveGroup({ centerId, groupId: fromGroupId, studentId, lastDay: B.addDays(date, -1), actorId });
  return enrollStudent({ centerId, groupId: toGroupId, studentId, startDate: date, actorId });
}

export async function createFreeze(params: {
  centerId: string;
  groupId: string;
  studentId: string;
  fromDate: string;
  toDate: string;
  reason: string | null;
  actorId: string | null;
}) {
  const { centerId, groupId, studentId, fromDate, toDate, reason, actorId } = params;
  if (fromDate > toDate) throw new BillingError("Muzlatish sanalarini to'g'ri kiriting (boshi ≤ oxiri)");
  const enrollment = await prisma.groupStudent.findFirst({
    where: { centerId, groupId, studentId },
    select: { id: true },
  });
  if (!enrollment) throw new BillingError("O'quvchi bu guruhda emas", 404);
  const overlap = await prisma.groupFreeze.findFirst({
    where: {
      centerId,
      groupId,
      studentId,
      cancelledAt: null,
      fromDate: { lte: toDate },
      toDate: { gte: fromDate },
    },
    select: { fromDate: true, toDate: true },
  });
  if (overlap) {
    throw new BillingError(
      `Bu oraliq mavjud muzlatish bilan kesishadi (${overlap.fromDate} — ${overlap.toDate})`,
      409
    );
  }
  const freeze = await prisma.groupFreeze.create({
    data: { centerId, groupId, studentId, fromDate, toDate, reason, createdById: actorId },
  });
  await reconcileStudentGroup(centerId, studentId, groupId, actorId, { fromDate, toDate });
  return freeze;
}

export async function cancelFreeze(centerId: string, freezeId: string, actorId: string | null) {
  const freeze = await prisma.groupFreeze.findFirst({
    where: { id: freezeId, centerId, cancelledAt: null },
  });
  if (!freeze) throw new BillingError('Muzlatish topilmadi', 404);
  await prisma.groupFreeze.update({ where: { id: freeze.id }, data: { cancelledAt: new Date() } });
  await reconcileStudentGroup(centerId, freeze.studentId, freeze.groupId, actorId, freeze);
}

/**
 * Muzlatishni `resumeDate` dan tugatish ("davom ettirish"): o'tgan muzlatilgan kunlar muzlatilgan bo'lib qoladi,
 * `resumeDate` va undan keyingi kunlar yana hisoblanadi (hisoblar qayta o'lchanib, farqi tuzatish yozuvi bilan
 * yoziladi, eski yozuvlar o'zgarmaydi). Muzlatish hali boshlanmagan bo'lsa (`resumeDate` ≤ boshlanish), u
 * butunlay bekor qilinadi. Allaqachon tugagan muzlatishni davom ettirib bo'lmaydi.
 */
export async function resumeFreeze(centerId: string, freezeId: string, resumeDate: string, actorId: string | null) {
  const freeze = await prisma.groupFreeze.findFirst({
    where: { id: freezeId, centerId, cancelledAt: null },
  });
  if (!freeze) throw new BillingError('Muzlatish topilmadi', 404);
  if (resumeDate > freeze.toDate) throw new BillingError('Bu muzlatish allaqachon tugagan', 409);
  if (resumeDate <= freeze.fromDate) {
    await cancelFreeze(centerId, freezeId, actorId);
    return { cancelled: true as const, from: freeze.fromDate, to: freeze.toDate, newTo: null };
  }
  const newTo = B.addDays(resumeDate, -1);
  // Faqat muzlatish hali o'zgarmagan bo'lsa yoziladi: parallel so'rov ikki marta tuzatish yozmasin
  const done = await prisma.groupFreeze.updateMany({
    where: { id: freeze.id, centerId, cancelledAt: null, toDate: freeze.toDate },
    data: { toDate: newTo },
  });
  if (done.count === 0) {
    throw new BillingError("Muzlatish boshqa so'rov tomonidan o'zgartirilgan. Sahifani yangilang", 409);
  }
  await reconcileStudentGroup(centerId, freeze.studentId, freeze.groupId, actorId, {
    fromDate: resumeDate,
    toDate: freeze.toDate,
  });
  return { cancelled: false as const, from: freeze.fromDate, to: freeze.toDate, newTo };
}

// ---------------------------------------------------------------------------
// Balans
// ---------------------------------------------------------------------------

export interface StudentBalance {
  paid: number;
  charged: number;
  refunded: number;
  balance: number;
}

/** Bir yoki bir nechta o'quvchining balansi (studentIds bo'lmasa, markazdagi hamma) */
export async function getBalances(
  centerId: string,
  studentIds?: string[]
): Promise<Map<string, StudentBalance>> {
  const start = (await billingStart(centerId)) ?? new Date();
  const startMonth = B.monthOf(B.tashkentYmd(start));
  const studentFilter = studentIds ? { studentId: { in: studentIds } } : {};

  const [pays, charges, refunds] = await Promise.all([
    // Faqat bekor qilinmagan "o'qish to'lovi" balansga kiradi: ro'yxatdan o'tish, kitob, imtihon kabi
    // to'lovlar kirim hisoblanadi, lekin o'qish qarzini yopmaydi (eski yozuvlar standart bo'yicha o'qish to'lovi)
    prisma.payment.groupBy({
      by: ['studentId'],
      where: {
        centerId,
        ...studentFilter,
        voidedAt: null,
        purpose: 'TUITION',
        OR: [{ paidAt: { gte: start } }, { forMonth: { gte: startMonth } }],
      },
      _sum: { amount: true, discount: true, refundedAmount: true },
    }),
    prisma.charge.groupBy({
      by: ['studentId'],
      where: { centerId, status: 'ACTIVE', ...studentFilter },
      _sum: { amount: true },
    }),
    prisma.chargeRefund.groupBy({
      by: ['studentId'],
      where: { centerId, charge: { status: 'ACTIVE' }, ...studentFilter },
      _sum: { amount: true },
    }),
  ]);

  const map = new Map<string, StudentBalance>();
  const get = (id: string) => {
    let b = map.get(id);
    if (!b) {
      b = { paid: 0, charged: 0, refunded: 0, balance: 0 };
      map.set(id, b);
    }
    return b;
  };
  for (const id of studentIds ?? []) get(id);
  for (const p of pays) {
    get(p.studentId).paid = B.paymentCredit({
      amount: p._sum.amount ?? 0,
      discount: p._sum.discount ?? 0,
      refundedAmount: p._sum.refundedAmount ?? 0,
    });
  }
  for (const c of charges) get(c.studentId).charged = c._sum.amount ?? 0;
  for (const r of refunds) get(r.studentId).refunded = r._sum.amount ?? 0;
  for (const b of map.values()) b.balance = b.paid - (b.charged - b.refunded);
  return map;
}

export async function getBalance(centerId: string, studentId: string): Promise<StudentBalance> {
  return (await getBalances(centerId, [studentId])).get(studentId)!;
}

/** Bosh sahifa va moliya uchun: qarzdorlar soni, jami qarz va eng katta qarzdorlar */
export async function debtSummary(centerId: string, top = 5) {
  const students = await prisma.user.findMany({
    where: { centerId, role: 'STUDENT' },
    select: { id: true, fullName: true, phone: true },
  });
  const balances = await getBalances(centerId);
  const debtors = students
    .map((s) => ({ ...s, debt: -(balances.get(s.id)?.balance ?? 0) }))
    .filter((d) => d.debt > 0)
    .sort((a, b) => b.debt - a.debt);
  return {
    count: debtors.length,
    total: debtors.reduce((s, d) => s + d.debt, 0),
    top: debtors.slice(0, top),
    all: debtors,
  };
}

// ---------------------------------------------------------------------------
// Qarzdorlar sahifasi
// ---------------------------------------------------------------------------

export async function listDebtors(
  centerId: string,
  filters: { q?: string; groupId?: string; teacherId?: string }
) {
  const q = filters.q?.trim();
  const enrollmentFilter =
    filters.groupId || filters.teacherId
      ? {
          enrollments: {
            some: {
              ...(filters.groupId ? { groupId: filters.groupId } : {}),
              ...(filters.teacherId ? { group: { teacherId: filters.teacherId } } : {}),
            },
          },
        }
      : {};
  const students = await prisma.user.findMany({
    where: {
      centerId,
      role: 'STUDENT',
      ...enrollmentFilter,
      ...(q
        ? {
            OR: [
              { fullName: { contains: q, mode: 'insensitive' as const } },
              { phone: { contains: q.replace(/[^\d+]/g, '') || q } },
              { studentCode: { contains: q.toUpperCase().replace(/[\s-]+/g, '') } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      fullName: true,
      phone: true,
      studentCode: true,
      isActive: true,
      enrollments: {
        select: {
          group: { select: { id: true, name: true, teacher: { select: { id: true, fullName: true } } } },
        },
      },
    },
  });
  const ids = students.map((s) => s.id);
  if (ids.length === 0) return { rows: [], count: 0, totalDebt: 0 };
  const balances = await getBalances(centerId, ids);
  const debtorIds = ids.filter((id) => (balances.get(id)?.balance ?? 0) < 0);
  const [notes, lastPays, openings] = await Promise.all([
    prisma.debtorNote.findMany({ where: { centerId, studentId: { in: debtorIds } } }),
    prisma.payment.groupBy({
      by: ['studentId'],
      where: { centerId, studentId: { in: debtorIds }, voidedAt: null },
      _max: { paidAt: true },
    }),
    openingDebtAmounts(centerId, debtorIds),
  ]);
  const noteBy = new Map(notes.map((n) => [n.studentId, n]));
  const lastBy = new Map(lastPays.map((p) => [p.studentId, p._max.paidAt]));
  const rows = students
    .filter((s) => debtorIds.includes(s.id))
    .map((s) => ({
      id: s.id,
      fullName: s.fullName,
      phone: s.phone,
      studentCode: s.studentCode,
      isActive: s.isActive,
      groups: s.enrollments.map((e) => ({
        id: e.group.id,
        name: e.group.name,
        teacher: e.group.teacher.fullName,
      })),
      debt: -(balances.get(s.id)?.balance ?? 0),
      // Eski qarz (EXXO CRM'gacha bo'lgan): kiritilgan jami summa, qarzdan oshmaydi
      openingDebt: Math.min(
        -(balances.get(s.id)?.balance ?? 0),
        (openings.get(s.id) ?? []).reduce((a, b) => a + b, 0)
      ),
      lastPaymentAt: lastBy.get(s.id) ?? null,
      contactStatus: noteBy.get(s.id)?.contactStatus ?? 'NONE',
      note: noteBy.get(s.id)?.note ?? null,
      noteUpdatedAt: noteBy.get(s.id)?.updatedAt ?? null,
    }))
    .sort((a, b) => b.debt - a.debt);
  return { rows, count: rows.length, totalDebt: rows.reduce((s, r) => s + r.debt, 0) };
}

// ---------------------------------------------------------------------------
// O'quvchi profili
// ---------------------------------------------------------------------------

export async function getStudentLedger(centerId: string, studentId: string) {
  const student = await prisma.user.findFirst({
    where: { id: studentId, centerId, role: 'STUDENT' },
    select: { id: true, fullName: true, phone: true, email: true, isActive: true, createdAt: true, studentCode: true },
  });
  if (!student) return null;
  const start = (await billingStart(centerId)) ?? new Date();
  const today = todayYmd();

  const [payments, charges, enrollments, freezes, prices, balance] = await Promise.all([
    // Bekor qilingan to'lovlar ham ko'rinadi (belgi bilan): moliyaviy tarix yo'qolmaydi
    prisma.payment.findMany({
      where: { centerId, studentId },
      orderBy: [{ paidAt: 'desc' }, { batchSeq: 'asc' }],
      take: 200,
      include: {
        group: { select: { id: true, name: true } },
        refunds: {
          orderBy: { createdAt: 'asc' },
          include: { receipts: { select: { id: true, number: true }, take: 1 } },
        },
      },
    }),
    prisma.charge.findMany({
      where: { centerId, studentId },
      orderBy: { createdAt: 'desc' },
      take: 300,
      include: {
        group: { select: { id: true, name: true } },
        refunds: { orderBy: { createdAt: 'asc' } },
      },
    }),
    prisma.groupStudent.findMany({
      where: { centerId, studentId },
      select: {
        id: true,
        joinedAt: true,
        group: {
          select: {
            ...groupBillingSelect,
            teacher: { select: { fullName: true } },
            course: { select: { ...groupBillingSelect.course.select, name: true } },
          },
        },
      },
    }),
    prisma.groupFreeze.findMany({
      where: { centerId, studentId },
      orderBy: { fromDate: 'desc' },
      include: { group: { select: { name: true } } },
    }),
    prisma.studentPrice.findMany({
      where: { centerId, studentId },
      orderBy: { validFrom: 'desc' },
      include: { group: { select: { name: true } } },
    }),
    getBalance(centerId, studentId),
  ]);

  return {
    student,
    balance,
    billingStartedAt: start,
    payments: payments.map((p) => ({
      ...p,
      countsToBalance: affectsTuitionBalance(p) && B.paymentCounts(p, start),
    })),
    charges: charges.map((c) => ({
      ...c,
      refunded: c.refunds.reduce((s, r) => s + r.amount, 0),
    })),
    enrollments: enrollments.map((e) => {
      const personal = B.pickPersonalPrice(
        prices.filter((p) => p.groupId === e.group.id),
        today
      );
      const pricing = B.resolvePricing({ course: e.group.course, group: e.group, personal });
      return {
        id: e.id,
        joinedAt: B.tashkentYmd(e.joinedAt),
        group: {
          id: e.group.id,
          name: e.group.name,
          isActive: e.group.isActive,
          daysOfWeek: e.group.daysOfWeek,
          teacher: e.group.teacher.fullName,
          courseName: e.group.course.name,
        },
        pricing,
      };
    }),
    freezes,
    prices,
  };
}

/** Qo'lda balansdan yechish ("Balansdan yechish") */
export async function manualCharge(params: {
  centerId: string;
  studentId: string;
  amount: number;
  comment: string;
  groupId: string | null;
  actorId: string;
}) {
  const { centerId, studentId, amount, comment, groupId, actorId } = params;
  const today = todayYmd();
  const dayStart = B.tashkentDayStart(today);
  const same = await prisma.charge.findFirst({
    where: {
      centerId,
      studentId,
      kind: 'MANUAL',
      status: 'ACTIVE',
      amount,
      comment,
      createdAt: { gte: dayStart },
    },
    select: { id: true },
  });
  if (same) {
    throw new BillingError(
      "Aynan shu summa va izoh bilan bugun allaqachon yechilgan. Xato bo'lsa, mavjud hisobni bekor qiling.",
      409
    );
  }
  await billingStart(centerId, true);
  return prisma.charge.create({
    data: {
      centerId,
      studentId,
      groupId,
      kind: 'MANUAL',
      source: 'MANUAL',
      period: today,
      periodStart: today,
      amount,
      comment,
      createdById: actorId,
    },
  });
}

export async function cancelCharge(centerId: string, chargeId: string, actorId: string, reason: string | null) {
  const { count } = await prisma.charge.updateMany({
    where: { id: chargeId, centerId, status: 'ACTIVE' },
    data: {
      status: 'CANCELLED',
      cancelledAt: new Date(),
      cancelledById: actorId,
      ...(reason ? { comment: reason } : {}),
    },
  });
  if (count === 0) throw new BillingError('Faol hisob topilmadi', 404);
}

// ---------------------------------------------------------------------------
// Eski (boshlang'ich) qarzlar
// ---------------------------------------------------------------------------

/** O'quvchilarning faol eski qarz summalari: studentId -> [summa, ...] */
export async function openingDebtAmounts(centerId: string, studentIds?: string[]) {
  const rows = await prisma.charge.findMany({
    where: {
      centerId,
      kind: OPENING_KIND,
      status: 'ACTIVE',
      ...(studentIds ? { studentId: { in: studentIds } } : {}),
    },
    select: { studentId: true, amount: true },
  });
  const map = new Map<string, number[]>();
  for (const r of rows) map.set(r.studentId, [...(map.get(r.studentId) ?? []), r.amount]);
  return map;
}

export interface OpeningDebtInput {
  studentId: string;
  amount: number;
  /** YYYY-MM-DD: qarz paydo bo'lgan sana (bilmasa bugun) */
  date: string;
  note: string | null;
}

/**
 * Eski qarzlarni yozish (bitta yoki Excel'dan ko'p). Guruhsiz hisob (kind OPENING), shuning uchun
 * o'qituvchi maoshidagi tushumga kirmaydi. To'lovlar uni boshqa hisoblar kabi yopadi.
 * Shu o'quvchida aynan shu summadagi faol eski qarz bo'lsa, o'tkazib yuboriladi (takror bosishdan himoya).
 */
export async function createOpeningDebts(params: {
  centerId: string;
  items: OpeningDebtInput[];
  source: 'MANUAL' | 'IMPORT';
  actorId: string;
}) {
  const { centerId, items, source, actorId } = params;
  if (items.length === 0) return { created: [] as { id: string; studentId: string; amount: number }[], skipped: 0 };
  await billingStart(centerId, true);
  return prisma.$transaction(async (tx) => {
    const existing = await tx.charge.findMany({
      where: {
        centerId,
        kind: OPENING_KIND,
        status: 'ACTIVE',
        studentId: { in: items.map((i) => i.studentId) },
      },
      select: { studentId: true, amount: true },
    });
    const taken = new Set(existing.map((e) => `${e.studentId}:${e.amount}`));
    const created: { id: string; studentId: string; amount: number }[] = [];
    let skipped = 0;
    for (const it of items) {
      const key = `${it.studentId}:${it.amount}`;
      if (taken.has(key)) {
        skipped++;
        continue;
      }
      taken.add(key);
      const c = await tx.charge.create({
        data: {
          centerId,
          studentId: it.studentId,
          groupId: null,
          kind: OPENING_KIND,
          source,
          period: it.date,
          periodStart: it.date,
          amount: it.amount,
          comment: it.note || OPENING_DEFAULT_COMMENT,
          createdById: actorId,
        },
        select: { id: true, studentId: true, amount: true },
      });
      created.push(c);
    }
    return { created, skipped };
  });
}
