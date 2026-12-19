import { prisma } from './prisma';
import { billingStart, getBalances } from './billing-service';
import { monthOf, tashkentYmd } from './billing';
import { monthRangeUtc } from './dates';
import {
  accrualForMonth,
  cashFlowForMonth,
  makeCheck,
  overallStatus,
  reconcile,
  type PriceIssue,
  type ReconCheck,
  type ReportCharge,
  type ReportPayment,
} from './finance-report';
import { methodReportKey } from './payment-methods';
import { coursePriceWarnings, groupPriceIssue } from './pricing-rules';

/**
 * Oylik moliyaviy hisobot: pul oqimi, hisob-kitob, ular orasidagi ko'prik va tekshiruvlar.
 * Faqat O'QIYDI (hech narsa yozmaydi). Markaz doim sessiyadan: boshqa markaz yozuvlari kirmaydi.
 * Qoidalar: docs/EXXO_FINANCE_RULES.md §6–7. Sof hisoblar: finance-report.ts.
 */

export async function getFinanceReport(centerId: string, month: string) {
  const { start, end } = monthRangeUtc(month);

  const [paymentRows, expenses, chargeRows, balances] = await Promise.all([
    // Bekor qilingan to'lovlar kirim emas. Oyga tegishli bo'lsa: shu oyda to'langan, yoki shu oyda
    // (oxirgi yoki aniq) qaytarilgan to'lovlar.
    prisma.payment.findMany({
      where: {
        centerId,
        voidedAt: null,
        OR: [
          { paidAt: { gte: start, lt: end } },
          { refundedAt: { gte: start, lt: end } },
          { refunds: { some: { createdAt: { gte: start, lt: end } } } },
        ],
      },
      select: {
        amount: true,
        discount: true,
        method: true,
        methodLabel: true,
        purpose: true,
        paidAt: true,
        refundedAmount: true,
        refundedAt: true,
        refunds: { select: { amount: true, createdAt: true } },
      },
    }),
    prisma.expense.findMany({
      where: {
        centerId,
        OR: [{ spentAt: { gte: start, lt: end } }, { category: 'SALARY', salaryMonth: month }],
      },
      select: { amount: true, category: true, spentAt: true, salaryMonth: true },
    }),
    prisma.charge.findMany({
      where: {
        centerId,
        status: 'ACTIVE',
        OR: [
          { period: { startsWith: month } },
          { periodStart: { startsWith: month } },
          { createdAt: { gte: start, lt: end } },
        ],
      },
      select: {
        amount: true,
        kind: true,
        status: true,
        period: true,
        periodStart: true,
        createdAt: true,
        refunds: { select: { amount: true } },
      },
    }),
    getBalances(centerId),
  ]);

  const charges: ReportCharge[] = chargeRows.map((c) => ({
    amount: c.amount,
    kind: c.kind,
    status: c.status,
    period: c.period,
    periodStart: c.periodStart,
    createdAt: c.createdAt,
    refundedSum: c.refunds.reduce((s, r) => s + r.amount, 0),
  }));

  // Usul kaliti: o'zi yozgan nom bo'lsa shu (alohida satr), aks holda eski enum qiymati
  const payments: ReportPayment[] = paymentRows.map((p) => ({
    amount: p.amount,
    discount: p.discount,
    method: methodReportKey(p.method, p.methodLabel),
    purpose: p.purpose,
    paidAt: p.paidAt,
    refundedAmount: p.refundedAmount,
    refundedAt: p.refundedAt,
    refunds: p.refunds.map((r) => ({ amount: r.amount, at: r.createdAt })),
  }));

  const cashFlow = cashFlowForMonth(month, payments, expenses);
  const accrual = accrualForMonth(month, charges, payments, expenses);
  const bridge = reconcile(cashFlow, accrual);

  // Joriy qarz va oldindan to'lov (hisobot oyidan qat'i nazar: hozirgi holat)
  let debtTotal = 0;
  let debtors = 0;
  let prepaid = 0;
  for (const b of balances.values()) {
    if (b.balance < 0) {
      debtTotal += -b.balance;
      debtors++;
    } else {
      prepaid += b.balance;
    }
  }

  const { checks, priceIssues } = await runChecks(centerId, start, end, bridge.balanced);

  return {
    month,
    cashFlow,
    accrual,
    bridge,
    receivables: { debtTotal, debtors, prepaid },
    checks,
    status: overallStatus(checks),
    priceIssues,
    notes: [
      "Yangi qaytarishlar aniq sanasi bilan hisoblanadi. Eski qaytarishlar to'lov darajasida yig'ilgan va oxirgi qaytarish sanasi bilan yozilgan: bir to'lovdan bir necha oyda qaytarilgan bo'lsa, eski qismi taxminiy.",
      "Bekor qilingan to'lovlar kirim hisoblanmaydi (na pul oqimida, na hisob-kitobda).",
      "Chegirma pul emas: pul oqimiga kirmaydi, hisob-kitobda daromadni kamaytiradi.",
      "O'qish to'lovi bo'lmagan kirimlar (ro'yxatdan o'tish, kitob, imtihon) pul oqimida va hisob-kitobda alohida qator bo'lib ko'rinadi; ular o'quvchi qarzini yopmaydi.",
      "Eski qarzlar (OPENING) bu oyning daromadi emas: ular oldingi davrlardan o'tgan debitorlik.",
    ],
  };
}

type CountSum = { n: number; sum: number };

async function runChecks(centerId: string, start: Date, end: Date, bridgeBalanced: boolean) {
  const billingFrom = (await billingStart(centerId)) ?? new Date();
  const billingMonth = monthOf(tashkentYmd(billingFrom));

  const [overPayments, overCharges, nonPositive, beforeBilling, dupes, orphanReceipts, groups, courses] =
    await Promise.all([
      prisma.$queryRaw<CountSum[]>`
        SELECT COUNT(*)::int AS n, COALESCE(SUM(refunded_amount - amount), 0)::float8 AS sum
        FROM payments
        WHERE center_id = ${centerId} AND refunded_amount > amount`,
      prisma.$queryRaw<CountSum[]>`
        SELECT COUNT(*)::int AS n, COALESCE(SUM(ABS(x.refunded - x.amount)), 0)::float8 AS sum FROM (
          SELECT c.id, c.amount, COALESCE(SUM(r.amount), 0) AS refunded
          FROM charges c LEFT JOIN charge_refunds r ON r.charge_id = c.id
          WHERE c.center_id = ${centerId} AND c.status = 'ACTIVE'
          GROUP BY c.id, c.amount
          HAVING COALESCE(SUM(r.amount), 0) > c.amount OR COALESCE(SUM(r.amount), 0) < 0
        ) x`,
      prisma.payment.aggregate({
        where: { centerId, amount: { lte: 0 } },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      // Faqat balansga kirishi kerak bo'lgan (o'qish to'lovi, bekor qilinmagan) to'lovlar
      prisma.payment.aggregate({
        where: {
          centerId,
          voidedAt: null,
          purpose: 'TUITION',
          paidAt: { lt: billingFrom },
          forMonth: { lt: billingMonth },
        },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      // Bo'lingan to'lovning bir xil qatorlari bitta amal (batch_id) hisoblanadi: takror emas
      prisma.$queryRaw<CountSum[]>`
        SELECT COUNT(*)::int AS n, COALESCE(SUM((d.cnt - 1) * d.amount), 0)::float8 AS sum FROM (
          SELECT student_id, amount, method, COUNT(DISTINCT COALESCE(batch_id, id)) AS cnt
          FROM payments
          WHERE center_id = ${centerId} AND refunded_amount = 0 AND voided_at IS NULL
            AND paid_at >= ${start} AND paid_at < ${end}
          GROUP BY student_id, amount, method, (paid_at AT TIME ZONE 'Asia/Tashkent')::date
          HAVING COUNT(DISTINCT COALESCE(batch_id, id)) > 1
        ) d`,
      // Qaytarish cheki to'lovga emas, qaytarishga (refundId) bog'lanadi: u "yetim" emas
      prisma.receipt.count({ where: { centerId, paymentId: null, refundId: null } }),
      prisma.group.findMany({
        where: { centerId, isActive: true, price: { not: null } },
        select: {
          id: true,
          name: true,
          pricingType: true,
          price: true,
          packageLessons: true,
          course: {
            select: {
              pricingType: true,
              monthlyFee: true,
              lessonPrice: true,
              packagePrice: true,
              packageLessons: true,
            },
          },
        },
      }),
      prisma.course.findMany({
        where: { centerId },
        select: {
          id: true,
          name: true,
          pricingType: true,
          monthlyFee: true,
          lessonPrice: true,
          packagePrice: true,
          packageLessons: true,
        },
      }),
    ]);

  const priceIssues: PriceIssue[] = [];
  for (const g of groups) {
    const w = groupPriceIssue(g.course, g);
    if (w) priceIssues.push({ entityType: 'GROUP', id: g.id, name: g.name, message: w.message, needsConfirm: w.needsConfirm });
  }
  for (const c of courses) {
    // Kursda faqat mutlaq tekshiruv (0 yoki 1000 dan kam): oldingi narx bilan solishtirish yo'q
    const w = coursePriceWarnings({ next: c })[0];
    if (w) priceIssues.push({ entityType: 'COURSE', id: c.id, name: c.name, message: w.message, needsConfirm: w.needsConfirm });
  }

  const checks: ReconCheck[] = [
    makeCheck({
      id: 'payments-over-refunded',
      label: "Qaytarilgan summa to'lovdan katta",
      count: overPayments[0]?.n ?? 0,
      amount: overPayments[0]?.sum ?? 0,
      severity: 'FAIL',
      okDetail: "Barcha qaytarishlar to'lov summasidan oshmaydi.",
      badDetail: "Ba'zi to'lovlardan qaytarilgan summa to'lov summasidan katta: balans noto'g'ri bo'lishi mumkin.",
    }),
    makeCheck({
      id: 'charges-over-refunded',
      label: "Hisobdan ortiqcha qaytarilgan",
      count: overCharges[0]?.n ?? 0,
      amount: overCharges[0]?.sum ?? 0,
      severity: 'FAIL',
      okDetail: "Hech bir hisobdan summasidan ko'p qaytarilmagan.",
      badDetail: "Ba'zi hisoblardan summasidan ko'p yoki manfiy qaytarilgan.",
    }),
    makeCheck({
      id: 'payments-nonpositive',
      label: "Summasi 0 yoki manfiy to'lovlar",
      count: nonPositive._count._all,
      amount: nonPositive._sum.amount ?? 0,
      severity: 'FAIL',
      okDetail: "Barcha to'lovlar musbat summada.",
      badDetail: "Summasi 0 yoki manfiy to'lovlar bor.",
    }),
    makeCheck({
      id: 'payments-before-billing',
      label: "Hisob boshlanishidan oldingi to'lovlar",
      count: beforeBilling._count._all,
      amount: beforeBilling._sum.amount ?? 0,
      severity: 'WARN',
      okDetail: "Hamma to'lovlar balansga kiradi.",
      badDetail: "Bu to'lovlar balansga kirmaydi (hisob yuritish boshlanishidan oldin qabul qilingan). Pul oqimida ko'rinadi.",
    }),
    makeCheck({
      id: 'duplicate-payments',
      label: "Takrorlangan bo'lishi mumkin bo'lgan to'lovlar (oy)",
      count: dupes[0]?.n ?? 0,
      amount: dupes[0]?.sum ?? 0,
      severity: 'WARN',
      okDetail: "Bu oyda bir kunda bir xil o'quvchi, summa va usulda takror to'lov yo'q.",
      badDetail: "Bir kunda bir xil o'quvchi, summa va usulda bir necha to'lov bor: tekshiring (summa — ortiqcha qismi).",
    }),
    makeCheck({
      id: 'orphan-receipts',
      label: "To'lovi o'chirilgan cheklar",
      count: orphanReceipts,
      severity: 'WARN',
      okDetail: "Hamma cheklar to'lovga bog'langan.",
      badDetail: "Ba'zi cheklarning to'lovi o'chirilgan (eski o'chirish). Yangi tizimda to'lov o'chirilmaydi, bekor qilinadi.",
    }),
    makeCheck({
      id: 'price-anomalies',
      label: "Shubhali narxlar (kurs va guruh)",
      count: priceIssues.length,
      severity: 'WARN',
      okDetail: "Kurs va guruh narxlari kutilgan oraliqda.",
      badDetail: "Ba'zi narxlar juda past yoki kurs narxidan keskin farq qiladi (masalan, 260 ← 260 000).",
    }),
    makeCheck({
      id: 'bridge-balanced',
      label: "Pul oqimi ↔ hisob-kitob ko'prigi tenglashadi",
      count: bridgeBalanced ? 0 : 1,
      severity: 'FAIL',
      okDetail: "Hisob-kitob foydasi − pul oqimi = debitorlik o'zgarishi − xarajat vaqti farqi.",
      badDetail: "Hisobot ichki tenglik buzilgan: dasturiy xato bo'lishi mumkin.",
    }),
  ];

  return { checks, priceIssues };
}
