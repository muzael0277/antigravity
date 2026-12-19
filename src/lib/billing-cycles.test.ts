import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CALENDAR_MONTH,
  DEFAULT_POLICY,
  addMonthsKeepDay,
  applyFirstPeriodToMonth,
  chargeKeyCycle,
  countedLessonDays,
  cycleAmount,
  cycleSpec,
  describeCycle,
  dueDate,
  dueWindows,
  nextBillingDay,
  parseCycleInput,
  parsePolicyInput,
  readPolicy,
  referenceWindow,
  resolveCycle,
  shouldBillAttendanceWithRules,
  windowAt,
  type CycleConfig,
} from './billing-cycles.ts';

const QUARTER: CycleConfig = { cycle: 'QUARTER', length: null, billingDay: null };
const D30: CycleConfig = { cycle: 'DAYS_30', length: null, billingDay: null };
const WD = [1, 3, 5]; // Du, Chor, Ju

test('cycleSpec: kalendar oy null, qolganlari oy/kun', () => {
  assert.equal(cycleSpec(CALENDAR_MONTH), null);
  assert.deepEqual(cycleSpec(QUARTER), { unit: 'MONTHS', length: 3 });
  assert.deepEqual(cycleSpec({ cycle: 'YEAR', length: null, billingDay: null }), { unit: 'MONTHS', length: 12 });
  assert.deepEqual(cycleSpec(D30), { unit: 'DAYS', length: 30 });
  assert.deepEqual(cycleSpec({ cycle: 'CUSTOM_DAYS', length: 14, billingDay: null }), { unit: 'DAYS', length: 14 });
  assert.deepEqual(cycleSpec({ cycle: 'MULTI_MONTH', length: 2, billingDay: null }), { unit: 'MONTHS', length: 2 });
});

test('resolveCycle: guruh kursni bosadi, bo\'sh bo\'lsa kurs, ikkalasi bo\'sh bo\'lsa kalendar oy', () => {
  assert.deepEqual(resolveCycle({}, {}), CALENDAR_MONTH);
  assert.equal(resolveCycle({ billingCycle: 'QUARTER' }, {}).cycle, 'QUARTER');
  assert.equal(resolveCycle({ billingCycle: 'QUARTER' }, { billingCycle: 'DAYS_30' }).cycle, 'DAYS_30');
  // guruh to'plami butunlay almashadi: kursdagi billingDay guruhga o'tmaydi
  const r = resolveCycle({ billingCycle: 'MULTI_MONTH', cycleLength: 2, billingDay: 5 }, { billingCycle: 'QUARTER' });
  assert.deepEqual(r, { cycle: 'QUARTER', length: null, billingDay: null });
  // kunlik davrda billingDay e'tiborga olinmaydi
  assert.equal(resolveCycle({ billingCycle: 'DAYS_30', billingDay: 5 }, {}).billingDay, null);
  // noto'g'ri qiymat — kalendar oy
  assert.deepEqual(resolveCycle({ billingCycle: 'XYZ' }, {}), CALENDAR_MONTH);
});

test('parseCycleInput: bo\'sh = meros, tekshiruvlar', () => {
  assert.deepEqual(parseCycleInput({}), { ok: true, data: { billingCycle: null, cycleLength: null, billingDay: null } });
  assert.deepEqual(parseCycleInput({ billingCycle: '' }), { ok: true, data: { billingCycle: null, cycleLength: null, billingDay: null } });
  assert.deepEqual(parseCycleInput({ billingCycle: 'QUARTER', cycleLength: 7, billingDay: 5 }), {
    ok: true,
    data: { billingCycle: 'QUARTER', cycleLength: null, billingDay: 5 },
  });
  assert.equal(parseCycleInput({ billingCycle: 'MULTI_MONTH' }).ok, false); // uzunlik majburiy
  assert.equal(parseCycleInput({ billingCycle: 'MULTI_MONTH', cycleLength: 25 }).ok, false);
  assert.equal(parseCycleInput({ billingCycle: 'MULTI_MONTH', cycleLength: 2 }).ok, true);
  assert.equal(parseCycleInput({ billingCycle: 'CUSTOM_DAYS' }).ok, false);
  assert.equal(parseCycleInput({ billingCycle: 'CUSTOM_DAYS', cycleLength: 367 }).ok, false);
  assert.equal(parseCycleInput({ billingCycle: 'CUSTOM_DAYS', cycleLength: 10 }).ok, true);
  assert.equal(parseCycleInput({ billingCycle: 'DAYS_30', billingDay: 5 }).ok, false); // kunlik davrda hisoblash kuni yo'q
  assert.equal(parseCycleInput({ billingCycle: 'QUARTER', billingDay: 29 }).ok, false);
  assert.equal(parseCycleInput({ billingCycle: 'WEEKLY' }).ok, false);
});

test('addMonthsKeepDay: oy qisqa bo\'lsa oxirgi kun, kun raqami saqlanadi', () => {
  assert.equal(addMonthsKeepDay('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonthsKeepDay('2026-01-31', 2), '2026-03-31');
  assert.equal(addMonthsKeepDay('2028-01-31', 1), '2028-02-29');
  assert.equal(addMonthsKeepDay('2026-11-15', 3), '2027-02-15');
  assert.equal(addMonthsKeepDay('2026-12-10', 12), '2027-12-10');
});

test('nextBillingDay', () => {
  assert.equal(nextBillingDay('2026-03-03', 5), '2026-03-05');
  assert.equal(nextBillingDay('2026-03-05', 5), '2026-03-05');
  assert.equal(nextBillingDay('2026-03-06', 5), '2026-04-05');
  assert.equal(nextBillingDay('2026-12-20', 1), '2027-01-01');
});

test('windowAt: chorak qo\'shilgan kundan', () => {
  const w0 = windowAt('2026-11-15', QUARTER, 0)!;
  assert.deepEqual([w0.start, w0.end, w0.stub], ['2026-11-15', '2027-02-14', false]);
  const w1 = windowAt('2026-11-15', QUARTER, 1)!;
  assert.deepEqual([w1.start, w1.end], ['2027-02-15', '2027-05-14']);
  assert.equal(windowAt('2026-11-15', QUARTER, -1), null); // billingDay yo'q: stub yo'q
  assert.equal(windowAt('2026-11-15', CALENDAR_MONTH, 0), null);
});

test('windowAt: 31-kunda qo\'shilganda davrlar siljimaydi', () => {
  const m = { cycle: 'MULTI_MONTH', length: 1, billingDay: null } as const;
  assert.equal(windowAt('2026-01-31', m, 1)!.start, '2026-02-28');
  assert.equal(windowAt('2026-01-31', m, 1)!.end, '2026-03-30');
  assert.equal(windowAt('2026-01-31', m, 2)!.start, '2026-03-31');
});

test('windowAt: har 30 kun, davrlar uzluksiz va ustma-ust tushmaydi', () => {
  const a = windowAt('2026-12-01', D30, 0)!;
  const b = windowAt('2026-12-01', D30, 1)!;
  assert.deepEqual([a.start, a.end], ['2026-12-01', '2026-12-30']);
  assert.deepEqual([b.start, b.end], ['2026-12-31', '2027-01-29']);
});

test('windowAt: hisoblash kuni — stub va keyingi davr', () => {
  const cfg: CycleConfig = { cycle: 'QUARTER', length: null, billingDay: 5 };
  const stub = windowAt('2026-11-20', cfg, -1)!;
  assert.deepEqual([stub.start, stub.end, stub.stub], ['2026-11-20', '2026-12-04', true]);
  const w0 = windowAt('2026-11-20', cfg, 0)!;
  assert.deepEqual([w0.start, w0.end], ['2026-12-05', '2027-03-04']);
  // qo'shilgan kun hisoblash kuniga teng: stub yo'q
  assert.equal(windowAt('2026-12-05', cfg, -1), null);
  assert.equal(windowAt('2026-12-05', cfg, 0)!.start, '2026-12-05');
});

test('dueWindows: bugungacha boshlangan va chegaradan oldin tugamaganlar', () => {
  const ws = dueWindows('2026-01-10', QUARTER, '2026-12-19', '2026-01-01');
  assert.deepEqual(ws.map((w) => w.start), ['2026-01-10', '2026-04-10', '2026-07-10', '2026-10-10']);
  // orqaga qaytish chegarasi: faqat joriy davr
  const recent = dueWindows('2026-01-10', QUARTER, '2026-12-19', '2026-12-01');
  assert.deepEqual(recent.map((w) => w.start), ['2026-10-10']);
  // kelajakda qo'shilgan o'quvchi
  assert.deepEqual(dueWindows('2027-01-01', QUARTER, '2026-12-19', '2026-01-01'), []);
  // kalendar oy: bo'sh (eski yo'l)
  assert.deepEqual(dueWindows('2026-01-10', CALENDAR_MONTH, '2026-12-19', '2026-01-01'), []);
});

test('dueWindows: stub bilan boshlanadi, kunlik davr uzluksiz', () => {
  const cfg: CycleConfig = { cycle: 'MULTI_MONTH', length: 1, billingDay: 5 };
  const ws = dueWindows('2026-11-20', cfg, '2026-12-19', '2026-01-01');
  assert.deepEqual(ws.map((w) => [w.start, w.stub]), [['2026-11-20', true], ['2026-12-05', false]]);
  const days = dueWindows('2026-12-01', D30, '2027-02-10', '2026-01-01');
  assert.deepEqual(days.map((w) => w.start), ['2026-12-01', '2026-12-31', '2027-01-30']);
});

test('referenceWindow: stub uchun keyingi oddiy davr', () => {
  const cfg: CycleConfig = { cycle: 'QUARTER', length: null, billingDay: 5 };
  const stub = windowAt('2026-11-20', cfg, -1)!;
  assert.equal(referenceWindow('2026-11-20', cfg, stub).start, '2026-12-05');
  const w0 = windowAt('2026-11-20', cfg, 0)!;
  assert.equal(referenceWindow('2026-11-20', cfg, w0), w0);
});

test('cycleAmount: oddiy davr to\'liq narx', () => {
  const w = windowAt('2026-10-01', QUARTER, 0)!;
  const r = cycleAmount(900000, '2026-10-01', QUARTER, w, WD, { firstPeriod: 'PRORATE' });
  assert.equal(r.amount, 900000);
  assert.equal(r.full, true);
  assert.ok(r.unitCount > 30);
});

test('cycleAmount: stub — proporsiya, to\'liq, tekin', () => {
  const cfg: CycleConfig = { cycle: 'MULTI_MONTH', length: 1, billingDay: 1 };
  // 2026-12-20 qo'shildi, hisoblash kuni 1: stub 20–31 dekabr, solishtirma davr 1–31 yanvar
  const stub = windowAt('2026-12-20', cfg, -1)!;
  assert.deepEqual([stub.start, stub.end], ['2026-12-20', '2026-12-31']);
  const ref = referenceWindow('2026-12-20', cfg, stub);
  assert.deepEqual([ref.start, ref.end], ['2027-01-01', '2027-01-31']);
  const total = countedLessonDays(ref.start, ref.end, WD).length;
  const covered = countedLessonDays(stub.start, stub.end, WD).length;
  const pr = cycleAmount(300000, '2026-12-20', cfg, stub, WD, { firstPeriod: 'PRORATE' });
  assert.equal(pr.unitCount, total);
  assert.equal(pr.lessons, covered);
  assert.equal(pr.amount, Math.round((300000 * covered) / total / 1000) * 1000);
  assert.ok(pr.amount > 0 && pr.amount < 300000);
  assert.equal(cycleAmount(300000, '2026-12-20', cfg, stub, WD, { firstPeriod: 'FULL' }).amount, 300000);
  const free = cycleAmount(300000, '2026-12-20', cfg, stub, WD, { firstPeriod: 'FREE' });
  assert.equal(free.amount, 0);
  assert.equal(free.free, true);
});

test('cycleAmount: bayram qoidasi SKIP — bayram kunlari sanalmaydi', () => {
  const w = windowAt('2026-12-01', { cycle: 'MULTI_MONTH', length: 1, billingDay: null }, 0)!;
  const cfg: CycleConfig = { cycle: 'MULTI_MONTH', length: 1, billingDay: null };
  const plain = cycleAmount(100000, '2026-12-01', cfg, w, WD, { firstPeriod: 'PRORATE' });
  const skip = cycleAmount(100000, '2026-12-01', cfg, w, WD, { firstPeriod: 'PRORATE', holidays: new Set(['2026-12-02', '2026-12-04']) });
  assert.equal(plain.unitCount - skip.unitCount, 2); // 2-dekabr (Chor) va 4-dekabr (Ju) dars kuni
});

test('countedLessonDays: faqat dars kunidagi bayram chiqariladi', () => {
  // 2026-12-02 — seshanba (dars kuni emas), 2026-12-04 — juma (dars kuni)
  const all = countedLessonDays('2026-12-01', '2026-12-07', WD);
  assert.deepEqual(all, ['2026-12-02', '2026-12-04', '2026-12-07']); // Chor 2-dekabr
  const skip = countedLessonDays('2026-12-01', '2026-12-07', WD, new Set(['2026-12-04', '2026-12-05']));
  assert.deepEqual(skip, ['2026-12-02', '2026-12-07']);
});

test('applyFirstPeriodToMonth: to\'liq oy o\'zgarmaydi, qisqa oy qoidaga ko\'ra', () => {
  assert.deepEqual(applyFirstPeriodToMonth({ amount: 100000, full: true }, 100000, 'FREE'), { amount: 100000, free: false });
  assert.deepEqual(applyFirstPeriodToMonth({ amount: 40000, full: false }, 100000, 'PRORATE'), { amount: 40000, free: false });
  assert.deepEqual(applyFirstPeriodToMonth({ amount: 40000, full: false }, 100000, 'FULL'), { amount: 100000, free: false });
  assert.deepEqual(applyFirstPeriodToMonth({ amount: 40000, full: false }, 100000, 'FREE'), { amount: 0, free: true });
});

test('readPolicy: noto\'g\'ri qiymatlar standartga qaytadi', () => {
  assert.deepEqual(readPolicy(null), DEFAULT_POLICY);
  assert.deepEqual(readPolicy('x'), DEFAULT_POLICY);
  assert.deepEqual(readPolicy({ firstPeriod: 'FREE', holidayRule: 'SKIP', excusedBilled: true, graceDays: 5 }), {
    firstPeriod: 'FREE',
    holidayRule: 'SKIP',
    excusedBilled: true,
    graceDays: 5,
  });
  assert.deepEqual(readPolicy({ firstPeriod: 'X', holidayRule: 1, excusedBilled: 'yes', graceDays: -1 }), DEFAULT_POLICY);
  assert.equal(readPolicy({ graceDays: 999 }).graceDays, 0);
});

test('parsePolicyInput: qisman yangilash va tekshiruv', () => {
  const r = parsePolicyInput({ graceDays: 3 }, DEFAULT_POLICY);
  assert.deepEqual(r, { ok: true, data: { ...DEFAULT_POLICY, graceDays: 3 } });
  assert.equal(parsePolicyInput({ graceDays: 61 }, DEFAULT_POLICY).ok, false);
  assert.equal(parsePolicyInput({ graceDays: 1.5 }, DEFAULT_POLICY).ok, false);
  assert.equal(parsePolicyInput({ firstPeriod: 'HALF' }, DEFAULT_POLICY).ok, false);
  assert.equal(parsePolicyInput({ holidayRule: 'NO' }, DEFAULT_POLICY).ok, false);
  assert.equal(parsePolicyInput({ excusedBilled: 'true' }, DEFAULT_POLICY).ok, false);
  const next = parsePolicyInput({ excusedBilled: true, holidayRule: 'SKIP' }, { ...DEFAULT_POLICY, graceDays: 2 });
  assert.deepEqual(next, { ok: true, data: { firstPeriod: 'PRORATE', holidayRule: 'SKIP', excusedBilled: true, graceDays: 2 } });
});

test('dueDate va chargeKeyCycle', () => {
  assert.equal(dueDate('2026-12-30', 3), '2027-01-02');
  assert.equal(dueDate('2026-12-30', 0), '2026-12-30');
  assert.equal(chargeKeyCycle('enr1', '2026-12-05'), 'C:enr1:2026-12-05');
});

test('shouldBillAttendanceWithRules: uzrli kelmaslik alohida qoida', () => {
  const base = { billAbsent: true, excused: false, excusedBilled: false };
  assert.equal(shouldBillAttendanceWithRules('PRESENT', base), true);
  assert.equal(shouldBillAttendanceWithRules('LATE', base), true);
  assert.equal(shouldBillAttendanceWithRules('ABSENT', base), true);
  assert.equal(shouldBillAttendanceWithRules('ABSENT', { ...base, billAbsent: false }), false);
  // uzrli: markaz "kelmaganni hisoblaydi" desa ham, uzrli hisoblanmaydi (standart)
  assert.equal(shouldBillAttendanceWithRules('ABSENT', { ...base, excused: true }), false);
  assert.equal(shouldBillAttendanceWithRules('ABSENT', { ...base, excused: true, excusedBilled: true }), true);
  assert.equal(shouldBillAttendanceWithRules('ABSENT', { billAbsent: false, excused: true, excusedBilled: true }), true);
  assert.equal(shouldBillAttendanceWithRules('UNKNOWN', base), false);
});

test('describeCycle', () => {
  assert.equal(describeCycle(CALENDAR_MONTH), 'Kalendar oy');
  assert.equal(describeCycle(QUARTER), 'Har 3 oy');
  assert.equal(describeCycle({ cycle: 'QUARTER', length: null, billingDay: 5 }), 'Har 3 oy, 5-kuni');
  assert.equal(describeCycle(D30), 'Har 30 kun');
  assert.equal(describeCycle({ cycle: 'MULTI_MONTH', length: 1, billingDay: null }), 'Har oy');
});
