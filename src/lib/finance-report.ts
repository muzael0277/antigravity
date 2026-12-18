/**
 * Moliyaviy hisobot (sof funksiyalar, bazaga murojaat yo'q).
 *
 * Ikki alohida asos, hech qachon aralashtirilmaydi:
 *  - PUL OQIMI (kassa): pul haqiqatan kirgan/chiqqan kun bo'yicha (to'lov `paidAt`, qaytarish `refundedAt`,
 *    xarajat `spentAt`). Chegirma pul emas, shuning uchun kassaga kirmaydi.
 *  - HISOB-KITOB (buxgalteriya): xizmat davri bo'yicha (hisob `period`, oylik `salaryMonth`).
 *    Daromad = faol hisoblar − qaytarilganlar − berilgan chegirmalar. Eski qarzlar (OPENING) bu oy
 *    daromadi emas: ular oldingi davrlardan o'tgan debitorlik.
 * `reconcile()` ikkalasi orasidagi farqni sabablar bo'yicha yig'indisi aniq tenglashadigan ko'prik bilan ko'rsatadi.
 *
 * Kunlar Asia/Tashkent bo'yicha. `@/` importlari yo'q: `node --test` da ishlaydi.
 */
import { monthOf, tashkentYmd } from './billing.ts';
import { OPENING_KIND } from './opening-debt.ts';

export interface ReportPayment {
  amount: number;
  discount: number;
  method: string;
  paidAt: Date;
  refundedAmount: number;
  refundedAt: Date | null;
}

export interface ReportCharge {
  amount: number;
  kind: string;
  status: string;
  period: string | null;
  periodStart: string | null;
  createdAt: Date;
  /** Shu hisobdan qaytarilgan summa (ChargeRefund yig'indisi) */
  refundedSum: number;
}

export interface ReportExpense {
  amount: number;
  category: string;
  spentAt: Date;
  salaryMonth: string | null;
}

/** Sana (Toshkent) bo'yicha "YYYY-MM" */
export const monthOfDate = (d: Date): string => monthOf(tashkentYmd(d));

function add(map: Record<string, number>, key: string, n: number) {
  map[key] = (map[key] ?? 0) + n;
}

// ---------------------------------------------------------------------------
// Pul oqimi (kassa)
// ---------------------------------------------------------------------------

export interface CashFlow {
  /** Oyda qabul qilingan pul (to'lov summalari, chegirmasiz) */
  cashIn: number;
  /** Oyda qaytarilgan pul */
  refundsOut: number;
  /** Oyda to'langan xarajatlar (oyliklar ham, to'langan kuni bo'yicha) */
  expensesOut: number;
  /** cashIn − refundsOut − expensesOut */
  net: number;
  paymentCount: number;
  cashInByMethod: Record<string, number>;
  expensesByCategory: Record<string, number>;
  /** Eslatma: berilgan chegirmalar pul emas, kassaga kirmaydi */
  discountsGiven: number;
}

export function cashFlowForMonth(month: string, payments: ReportPayment[], expenses: ReportExpense[]): CashFlow {
  let cashIn = 0;
  let refundsOut = 0;
  let expensesOut = 0;
  let discountsGiven = 0;
  let paymentCount = 0;
  const cashInByMethod: Record<string, number> = {};
  const expensesByCategory: Record<string, number> = {};

  for (const p of payments) {
    if (monthOfDate(p.paidAt) === month) {
      cashIn += p.amount;
      discountsGiven += p.discount;
      paymentCount++;
      add(cashInByMethod, p.method, p.amount);
    }
    // Eski ma'lumotda qaytarish to'lov darajasida jamlanadi va oxirgi qaytarish sanasi bilan yoziladi
    if (p.refundedAmount > 0 && p.refundedAt && monthOfDate(p.refundedAt) === month) {
      refundsOut += p.refundedAmount;
    }
  }
  for (const e of expenses) {
    if (monthOfDate(e.spentAt) === month) {
      expensesOut += e.amount;
      add(expensesByCategory, e.category, e.amount);
    }
  }
  return {
    cashIn,
    refundsOut,
    expensesOut,
    net: cashIn - refundsOut - expensesOut,
    paymentCount,
    cashInByMethod,
    expensesByCategory,
    discountsGiven,
  };
}

// ---------------------------------------------------------------------------
// Hisob-kitob (buxgalteriya)
// ---------------------------------------------------------------------------

/** Hisob qaysi oyga tegishli: oylik "YYYY-MM", dars "YYYY-MM-DD", paket/qo'lda — boshlanish yoki yozilgan sana */
export function chargeMonth(c: Pick<ReportCharge, 'period' | 'periodStart' | 'createdAt'>): string {
  const p = c.period;
  if (p && /^\d{4}-\d{2}(-\d{2})?$/.test(p)) return p.slice(0, 7);
  if (c.periodStart && /^\d{4}-\d{2}-\d{2}$/.test(c.periodStart)) return c.periodStart.slice(0, 7);
  return monthOfDate(c.createdAt);
}

/** Xarajat qaysi oyga tegishli: oylik — `salaryMonth`, qolganlari — to'langan oy */
export function expenseMonth(e: Pick<ReportExpense, 'category' | 'salaryMonth' | 'spentAt'>): string {
  if (e.category === 'SALARY' && e.salaryMonth && /^\d{4}-\d{2}$/.test(e.salaryMonth)) return e.salaryMonth;
  return monthOfDate(e.spentAt);
}

export interface Accrual {
  /** Oyga hisoblangan (faol) summa, eski qarzlarsiz */
  charged: number;
  /** Shu hisoblardan qaytarilgan (muzlatish, guruhdan chiqish) */
  chargeRefunds: number;
  chargedNet: number;
  /** Oyda berilgan chegirmalar (to'lov paytida) */
  discounts: number;
  /** chargedNet − discounts */
  netRevenue: number;
  /** Oyga tegishli xarajatlar (oyliklar ish haqi oyi bo'yicha) */
  expenses: number;
  /** netRevenue − expenses */
  profit: number;
  expensesByCategory: Record<string, number>;
  /** Eslatma: oyda yozilgan eski qarzlar (daromadga kirmaydi) */
  openingDebtsRecorded: number;
}

export function accrualForMonth(
  month: string,
  charges: ReportCharge[],
  payments: ReportPayment[],
  expenses: ReportExpense[],
): Accrual {
  let charged = 0;
  let chargeRefunds = 0;
  let openingDebtsRecorded = 0;
  for (const c of charges) {
    if (c.status !== 'ACTIVE' || chargeMonth(c) !== month) continue;
    if (c.kind === OPENING_KIND) {
      openingDebtsRecorded += c.amount;
      continue;
    }
    charged += c.amount;
    chargeRefunds += c.refundedSum;
  }
  let discounts = 0;
  for (const p of payments) {
    if (monthOfDate(p.paidAt) === month) discounts += p.discount;
  }
  let expenseTotal = 0;
  const expensesByCategory: Record<string, number> = {};
  for (const e of expenses) {
    if (expenseMonth(e) === month) {
      expenseTotal += e.amount;
      add(expensesByCategory, e.category, e.amount);
    }
  }
  const chargedNet = charged - chargeRefunds;
  const netRevenue = chargedNet - discounts;
  return {
    charged,
    chargeRefunds,
    chargedNet,
    discounts,
    netRevenue,
    expenses: expenseTotal,
    profit: netRevenue - expenseTotal,
    expensesByCategory,
    openingDebtsRecorded,
  };
}

// ---------------------------------------------------------------------------
// Ko'prik: hisob-kitob foydasi ↔ kassa oqimi
// ---------------------------------------------------------------------------

export interface Bridge {
  /** Hisob-kitob foydasi − kassa sof oqimi */
  difference: number;
  /**
   * Debitorlik o'zgarishi: daromad − yig'ilgan pul (qaytarilganini ayirib).
   * Musbat: hisoblangandan kam yig'ilgan (qarz o'sdi); manfiy: oldingi qarzlar yig'ildi.
   */
  receivablesChange: number;
  /** Xarajat vaqti farqi: oyga tegishli xarajat − shu oy to'langan xarajat (oldindan/keyin to'langan oyliklar) */
  expenseTiming: number;
  /** difference === receivablesChange − expenseTiming bo'lishi shart */
  balanced: boolean;
}

export function reconcile(cash: CashFlow, accrual: Accrual): Bridge {
  const difference = accrual.profit - cash.net;
  const receivablesChange = accrual.netRevenue - (cash.cashIn - cash.refundsOut);
  const expenseTiming = accrual.expenses - cash.expensesOut;
  return {
    difference,
    receivablesChange,
    expenseTiming,
    balanced: difference === receivablesChange - expenseTiming,
  };
}

// ---------------------------------------------------------------------------
// Tekshiruvlar (reconciliation checks)
// ---------------------------------------------------------------------------

export type CheckStatus = 'OK' | 'WARN' | 'FAIL';

export interface ReconCheck {
  id: string;
  label: string;
  status: CheckStatus;
  count: number;
  /** Tegishli summa (bo'lsa) */
  amount?: number;
  detail: string;
}

/** Shubhali narx (kurs yoki guruh): hisobotda ro'yxat sifatida ko'rsatiladi */
export interface PriceIssue {
  entityType: 'COURSE' | 'GROUP';
  id: string;
  name: string;
  message: string;
  needsConfirm: boolean;
}

/** `count` = 0 bo'lsa OK, aks holda berilgan jiddiylik */
export function makeCheck(params: {
  id: string;
  label: string;
  count: number;
  amount?: number;
  severity: 'WARN' | 'FAIL';
  okDetail: string;
  badDetail: string;
}): ReconCheck {
  const bad = params.count > 0;
  return {
    id: params.id,
    label: params.label,
    status: bad ? params.severity : 'OK',
    count: params.count,
    amount: params.amount,
    detail: bad ? params.badDetail : params.okDetail,
  };
}

/** Umumiy holat: eng yomon tekshiruv */
export function overallStatus(checks: ReconCheck[]): CheckStatus {
  if (checks.some((c) => c.status === 'FAIL')) return 'FAIL';
  if (checks.some((c) => c.status === 'WARN')) return 'WARN';
  return 'OK';
}
