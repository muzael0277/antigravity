import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  accrualForMonth,
  cashFlowForMonth,
  chargeMonth,
  expenseMonth,
  makeCheck,
  monthOfDate,
  overallStatus,
  reconcile,
  refundEvents,
  type ReportCharge,
  type ReportExpense,
  type ReportPayment,
} from './finance-report.ts';

const pay = (over: Partial<ReportPayment> = {}): ReportPayment => ({
  amount: 100000,
  discount: 0,
  method: 'CASH',
  paidAt: new Date('2026-12-10T08:00:00Z'),
  refundedAmount: 0,
  refundedAt: null,
  ...over,
});

const charge = (over: Partial<ReportCharge> = {}): ReportCharge => ({
  amount: 260000,
  kind: 'MONTHLY',
  status: 'ACTIVE',
  period: '2026-12',
  periodStart: '2026-12-01',
  createdAt: new Date('2026-12-01T05:00:00Z'),
  refundedSum: 0,
  ...over,
});

const exp = (over: Partial<ReportExpense> = {}): ReportExpense => ({
  amount: 50000,
  category: 'RENT',
  spentAt: new Date('2026-12-05T08:00:00Z'),
  salaryMonth: null,
  ...over,
});

test("monthOfDate: Toshkent vaqti bo'yicha oy (UTC kechasi keyingi oyga o'tadi)", () => {
  assert.equal(monthOfDate(new Date('2026-11-30T18:59:59Z')), '2026-11');
  assert.equal(monthOfDate(new Date('2026-11-30T19:00:00Z')), '2026-12');
});

test("cashFlow: to'lov summasi kassaga kiradi, chegirma kirmaydi", () => {
  const cf = cashFlowForMonth('2026-12', [pay({ amount: 200000, discount: 60000 })], []);
  assert.equal(cf.cashIn, 200000);
  assert.equal(cf.discountsGiven, 60000);
  assert.equal(cf.net, 200000);
});

test('cashFlow: usullar bo\'yicha taqsimot', () => {
  const cf = cashFlowForMonth(
    '2026-12',
    [pay({ method: 'CASH', amount: 100000 }), pay({ method: 'CLICK', amount: 150000 }), pay({ method: 'CASH', amount: 50000 })],
    []
  );
  assert.deepEqual(cf.cashInByMethod, { CASH: 150000, CLICK: 150000 });
  assert.equal(cf.paymentCount, 3);
});

test("cashFlow: boshqa oydagi to'lov kirmaydi, lekin shu oydagi qaytarish chiqim bo'ladi", () => {
  const nov = pay({
    paidAt: new Date('2026-11-20T08:00:00Z'),
    amount: 300000,
    refundedAmount: 100000,
    refundedAt: new Date('2026-12-03T08:00:00Z'),
  });
  const cf = cashFlowForMonth('2026-12', [nov], []);
  assert.equal(cf.cashIn, 0);
  assert.equal(cf.refundsOut, 100000);
  assert.equal(cf.net, -100000);
});

test("cashFlow: o'sha oyda to'langan va qaytarilgan pul sof 0", () => {
  const p = pay({ amount: 100000, refundedAmount: 100000, refundedAt: new Date('2026-12-11T08:00:00Z') });
  const cf = cashFlowForMonth('2026-12', [p], []);
  assert.equal(cf.net, 0);
});

test("cashFlow: xarajat to'langan oyda chiqim (oylik ham to'langan kuni)", () => {
  const salaryPaidDec = exp({
    category: 'SALARY',
    amount: 400000,
    spentAt: new Date('2026-12-02T08:00:00Z'),
    salaryMonth: '2026-11',
  });
  const cf = cashFlowForMonth('2026-12', [], [salaryPaidDec, exp()]);
  assert.equal(cf.expensesOut, 450000);
  assert.deepEqual(cf.expensesByCategory, { SALARY: 400000, RENT: 50000 });
});

test('chargeMonth: oylik, dars, paket va qo\'lda hisob davri', () => {
  assert.equal(chargeMonth(charge({ period: '2026-12' })), '2026-12');
  assert.equal(chargeMonth(charge({ period: '2026-12-15' })), '2026-12');
  assert.equal(chargeMonth(charge({ period: 'PKG-2', periodStart: '2026-11-20' })), '2026-11');
  assert.equal(
    chargeMonth(charge({ period: null, periodStart: null, createdAt: new Date('2026-12-20T08:00:00Z') })),
    '2026-12'
  );
});

test("expenseMonth: oylik ish haqi oyi bo'yicha, qolgan xarajat to'langan oy", () => {
  assert.equal(expenseMonth(exp({ category: 'SALARY', salaryMonth: '2026-11' })), '2026-11');
  assert.equal(expenseMonth(exp({ category: 'SALARY', salaryMonth: null })), '2026-12');
  assert.equal(expenseMonth(exp({ category: 'RENT', salaryMonth: '2026-10' })), '2026-12');
});

test('accrual: faol hisoblar, qaytarilganlar va chegirma daromadni kamaytiradi', () => {
  const a = accrualForMonth(
    '2026-12',
    [charge({ amount: 260000, refundedSum: 60000 }), charge({ amount: 100000, period: '2026-12-08', kind: 'LESSON' })],
    [pay({ discount: 20000 })],
    []
  );
  assert.equal(a.charged, 360000);
  assert.equal(a.chargeRefunds, 60000);
  assert.equal(a.chargedNet, 300000);
  assert.equal(a.discounts, 20000);
  assert.equal(a.netRevenue, 280000);
});

test('accrual: bekor qilingan hisob va boshqa oy hisobi kirmaydi', () => {
  const a = accrualForMonth(
    '2026-12',
    [charge({ status: 'CANCELLED' }), charge({ period: '2026-11' }), charge({ amount: 100000 })],
    [],
    []
  );
  assert.equal(a.charged, 100000);
});

test("accrual: eski qarz (OPENING) daromadga kirmaydi, alohida eslatma bo'ladi", () => {
  const a = accrualForMonth(
    '2026-12',
    [charge({ kind: 'OPENING', amount: 500000, period: '2026-12-01', periodStart: '2026-12-01' }), charge()],
    [],
    []
  );
  assert.equal(a.charged, 260000);
  assert.equal(a.openingDebtsRecorded, 500000);
});

test('accrual: oylik ish haqi ish haqi oyi bo\'yicha, to\'langan oy emas', () => {
  const salary = exp({ category: 'SALARY', amount: 400000, spentAt: new Date('2026-12-02T08:00:00Z'), salaryMonth: '2026-11' });
  assert.equal(accrualForMonth('2026-11', [], [], [salary]).expenses, 400000);
  assert.equal(accrualForMonth('2026-12', [], [], [salary]).expenses, 0);
});

test("pul oqimi va foyda ajratilgan: oldindan to'lov kassani oshiradi, daromadni emas", () => {
  // Dekabrda 3 oylik oldindan to'landi, lekin faqat dekabr hisoblandi
  const payments = [pay({ amount: 780000 })];
  const charges = [charge({ amount: 260000 })];
  const cash = cashFlowForMonth('2026-12', payments, []);
  const accrual = accrualForMonth('2026-12', charges, payments, []);
  assert.equal(cash.cashIn, 780000);
  assert.equal(accrual.netRevenue, 260000);
  const bridge = reconcile(cash, accrual);
  assert.equal(bridge.receivablesChange, -520000); // qarz emas, oldindan to'lov o'sdi
  assert.equal(bridge.balanced, true);
});

test("ko'prik: farq = debitorlik o'zgarishi − xarajat vaqti farqi (aniq tenglik)", () => {
  const payments = [pay({ amount: 500000, discount: 30000 }), pay({ amount: 120000, method: 'CLICK' })];
  const charges = [charge({ amount: 260000, refundedSum: 20000 }), charge({ amount: 300000, period: '2026-12-02', kind: 'LESSON' })];
  const expenses = [
    exp({ amount: 90000 }),
    exp({ category: 'SALARY', amount: 400000, spentAt: new Date('2026-12-02T08:00:00Z'), salaryMonth: '2026-11' }),
    exp({ category: 'SALARY', amount: 250000, spentAt: new Date('2027-01-03T08:00:00Z'), salaryMonth: '2026-12' }),
  ];
  const cash = cashFlowForMonth('2026-12', payments, expenses);
  const accrual = accrualForMonth('2026-12', charges, payments, expenses);
  const b = reconcile(cash, accrual);
  assert.equal(b.difference, accrual.profit - cash.net);
  assert.equal(b.balanced, true);
  assert.equal(b.expenseTiming, accrual.expenses - cash.expensesOut);
});

test("ko'prik: ko'p tasodifiy to'plamda doim tenglashadi", () => {
  let seed = 12345;
  const rnd = (n: number) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };
  const day = (m: number) => new Date(Date.UTC(2026, m - 1, 1 + rnd(27), 8));
  for (let round = 0; round < 50; round++) {
    const payments = Array.from({ length: rnd(12) }, () => {
      const amount = (1 + rnd(50)) * 10000;
      const refunded = rnd(3) === 0 ? rnd(amount / 10000) * 10000 : 0;
      return pay({
        amount,
        discount: rnd(4) * 5000,
        paidAt: day(11 + rnd(2)),
        refundedAmount: refunded,
        refundedAt: refunded ? day(11 + rnd(2)) : null,
      });
    });
    const charges = Array.from({ length: rnd(12) }, () =>
      charge({ amount: (1 + rnd(40)) * 10000, period: `2026-${11 + rnd(2)}`, refundedSum: rnd(3) * 10000 })
    );
    const expenses = Array.from({ length: rnd(8) }, () =>
      exp({
        amount: (1 + rnd(30)) * 10000,
        category: rnd(2) ? 'SALARY' : 'RENT',
        spentAt: day(11 + rnd(2)),
        salaryMonth: rnd(2) ? `2026-${11 + rnd(2)}` : null,
      })
    );
    for (const month of ['2026-11', '2026-12']) {
      const b = reconcile(cashFlowForMonth(month, payments, expenses), accrualForMonth(month, charges, payments, expenses));
      assert.equal(b.balanced, true, `${month}: round ${round}`);
    }
  }
});

test("makeCheck va overallStatus: 0 bo'lsa OK, aks holda jiddiylik", () => {
  const ok = makeCheck({ id: 'a', label: 'A', count: 0, severity: 'FAIL', okDetail: 'yaxshi', badDetail: 'yomon' });
  const warn = makeCheck({ id: 'b', label: 'B', count: 2, amount: 5, severity: 'WARN', okDetail: 'yaxshi', badDetail: 'yomon' });
  const fail = makeCheck({ id: 'c', label: 'C', count: 1, severity: 'FAIL', okDetail: 'yaxshi', badDetail: 'yomon' });
  assert.equal(ok.status, 'OK');
  assert.equal(ok.detail, 'yaxshi');
  assert.equal(warn.status, 'WARN');
  assert.equal(warn.amount, 5);
  assert.equal(overallStatus([ok]), 'OK');
  assert.equal(overallStatus([ok, warn]), 'WARN');
  assert.equal(overallStatus([ok, warn, fail]), 'FAIL');
});

// ---------------------------------------------------------------------------
// 2-bosqich: aniq qaytarishlar va o'qish to'lovi bo'lmagan kirimlar
// ---------------------------------------------------------------------------

test("refundEvents: aniq yozuv bo'lmasa eski qoida — bitta hodisa (refundedAmount, refundedAt)", () => {
  const at = new Date('2026-12-03T08:00:00Z');
  assert.deepEqual(refundEvents({ refundedAmount: 70000, refundedAt: at }), [{ amount: 70000, at }]);
  assert.deepEqual(refundEvents({ refundedAmount: 0, refundedAt: null }), []);
  // Sanasiz eski qaytarish hisobga olinmaydi (avvalgi xatti-harakat)
  assert.deepEqual(refundEvents({ refundedAmount: 70000, refundedAt: null }), []);
});

test("refundEvents: aniq yozuvlar o'z sanasi bilan, eski qoldiq refundedAt bilan", () => {
  const d1 = new Date('2026-11-05T08:00:00Z');
  const d2 = new Date('2026-12-10T08:00:00Z');
  const events = refundEvents({
    refundedAmount: 180000,
    refundedAt: d2,
    refunds: [
      { amount: 30000, at: d1 },
      { amount: 20000, at: d2 },
    ],
  });
  // 180000 − (30000 + 20000) = 130000 eski qoldiq, oxirgi sana bilan
  assert.deepEqual(events, [
    { amount: 30000, at: d1 },
    { amount: 20000, at: d2 },
    { amount: 130000, at: d2 },
  ]);
  // Hamma qaytarish aniq yozilgan bo'lsa qoldiq yo'q
  assert.equal(
    refundEvents({ refundedAmount: 50000, refundedAt: d2, refunds: [{ amount: 30000, at: d1 }, { amount: 20000, at: d2 }] }).length,
    2
  );
});

test("cashFlow: bir to'lovdan bir necha oyda qaytarilsa har oyga o'z qaytarishi tushadi", () => {
  const nov = pay({
    paidAt: new Date('2026-11-20T08:00:00Z'),
    amount: 300000,
    refundedAmount: 150000,
    refundedAt: new Date('2027-01-05T08:00:00Z'), // oxirgi qaytarish sanasi
    refunds: [
      { amount: 100000, at: new Date('2026-12-03T08:00:00Z') },
      { amount: 50000, at: new Date('2027-01-05T08:00:00Z') },
    ],
  });
  assert.equal(cashFlowForMonth('2026-11', [nov], []).refundsOut, 0);
  assert.equal(cashFlowForMonth('2026-12', [nov], []).refundsOut, 100000);
  assert.equal(cashFlowForMonth('2027-01', [nov], []).refundsOut, 50000);
});

test("cashFlow: eski qaytarish + yangi aniq qaytarish — jami yig'indi yo'qolmaydi", () => {
  const p = pay({
    amount: 400000,
    refundedAmount: 180000,
    refundedAt: new Date('2026-12-10T08:00:00Z'),
    refunds: [{ amount: 50000, at: new Date('2026-12-10T08:00:00Z') }],
  });
  assert.equal(cashFlowForMonth('2026-12', [p], []).refundsOut, 180000);
});

test("cashFlow: usul kaliti — o'zi yozgan nom alohida satr bo'ladi", () => {
  const cf = cashFlowForMonth(
    '2026-12',
    [pay({ method: 'UZUM', amount: 100000 }), pay({ method: 'Apelsin', amount: 40000 }), pay({ method: 'Apelsin', amount: 10000 })],
    []
  );
  assert.deepEqual(cf.cashInByMethod, { UZUM: 100000, Apelsin: 50000 });
});

test("accrual: o'qish to'lovi bo'lmagan kirim daromadga to'langan oyda qo'shiladi, qaytarilgani ayriladi", () => {
  const books = pay({
    amount: 80000,
    purpose: 'BOOKS',
    refundedAmount: 30000,
    refundedAt: new Date('2027-01-04T08:00:00Z'),
    refunds: [{ amount: 30000, at: new Date('2027-01-04T08:00:00Z') }],
  });
  const dec = accrualForMonth('2026-12', [charge({ amount: 260000 })], [books, pay({ amount: 260000 })], []);
  assert.equal(dec.otherIncome, 80000);
  assert.equal(dec.netRevenue, 260000 + 80000);
  const jan = accrualForMonth('2027-01', [], [books], []);
  assert.equal(jan.otherIncome, -30000);
  assert.equal(jan.netRevenue, -30000);
});

test("accrual: o'qish to'lovi (yoki maqsadsiz eski yozuv) otherIncome'ga kirmaydi", () => {
  const a = accrualForMonth(
    '2026-12',
    [charge({ amount: 260000 })],
    [pay({ purpose: 'TUITION' }), pay({ purpose: null }), pay({ purpose: undefined })],
    []
  );
  assert.equal(a.otherIncome, 0);
  assert.equal(a.netRevenue, 260000);
});

test("ko'prik: o'qish to'lovi bo'lmagan kirim qarz o'zgarishini buzmaydi (kassa ham, daromad ham o'sadi)", () => {
  const tuition = pay({ amount: 200000 });
  const reg = pay({ amount: 50000, purpose: 'REGISTRATION' });
  const charges = [charge({ amount: 260000 })];
  const before = reconcile(
    cashFlowForMonth('2026-12', [tuition], []),
    accrualForMonth('2026-12', charges, [tuition], [])
  );
  const after = reconcile(
    cashFlowForMonth('2026-12', [tuition, reg], []),
    accrualForMonth('2026-12', charges, [tuition, reg], [])
  );
  assert.equal(after.receivablesChange, before.receivablesChange);
  assert.equal(after.balanced, true);
});

test("ko'prik: maqsad va aniq qaytarishlar aralash bo'lsa ham doim tenglashadi", () => {
  let seed = 987654;
  const rnd = (n: number) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };
  const day = (m: number) => new Date(Date.UTC(2026, m - 1, 1 + rnd(27), 8));
  const purposes = ['TUITION', 'REGISTRATION', 'BOOKS', 'EXAM', 'OTHER', null];
  for (let round = 0; round < 60; round++) {
    const payments = Array.from({ length: rnd(12) }, () => {
      const amount = (1 + rnd(50)) * 10000;
      const refunds = Array.from({ length: rnd(3) }, () => ({ amount: (1 + rnd(amount / 10000)) * 5000, at: day(11 + rnd(2)) }));
      const exact = refunds.reduce((s, r) => s + r.amount, 0);
      const legacy = rnd(4) === 0 ? 5000 : 0;
      return pay({
        amount,
        discount: rnd(4) * 5000,
        paidAt: day(11 + rnd(2)),
        purpose: purposes[rnd(purposes.length)],
        refunds,
        refundedAmount: exact + legacy,
        refundedAt: exact + legacy > 0 ? day(11 + rnd(2)) : null,
      });
    });
    const charges = Array.from({ length: rnd(10) }, () => charge({ amount: (1 + rnd(40)) * 10000, period: `2026-${11 + rnd(2)}` }));
    for (const month of ['2026-11', '2026-12']) {
      const b = reconcile(cashFlowForMonth(month, payments, []), accrualForMonth(month, charges, payments, []));
      assert.equal(b.balanced, true, `${month}: round ${round}`);
    }
  }
});
