import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  addMonths,
  applyPersonal,
  chargeKeys,
  computeBalance,
  isoWeekday,
  lessonDaysBetween,
  monthEnd,
  monthLessonDays,
  monthsBetween,
  packageLeaveRefund,
  packagesNeeded,
  paymentCounts,
  paymentCredit,
  pickPersonalPrice,
  proratedMonthly,
  refundTarget,
  resolvePricing,
  round1000,
  shouldBillAttendance,
  tashkentDayStart,
  tashkentYmd,
  type CoursePricing,
  type RefundableCharge,
} from './billing.ts';
import { parseDays } from './schedule.ts';

const MWF = parseDays('Du-Chor-Ju'); // 1, 3, 5
const TTS = parseDays('Se-Pay-Sha'); // 2, 4, 6

test('sana yordamchilari', () => {
  assert.equal(isoWeekday('2026-12-14'), 1); // Dushanba
  assert.equal(isoWeekday('2026-12-20'), 7); // Yakshanba
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2024-03-01', -1), '2024-02-29');
  assert.equal(monthEnd('2026-02'), '2026-02-28');
  assert.equal(monthEnd('2024-02'), '2024-02-29');
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2026-01', -1), '2025-12');
  assert.deepEqual(monthsBetween('2026-11', '2027-01'), ['2026-11', '2026-12', '2027-01']);
  assert.deepEqual(monthsBetween('2027-01', '2026-12'), []);
});

test('Toshkent vaqti: kun chegarasi UTC+5', () => {
  // 2026-12-13 19:30 UTC = 2026-12-14 00:30 Toshkent
  assert.equal(tashkentYmd(new Date('2026-12-13T19:30:00Z')), '2026-12-14');
  assert.equal(tashkentYmd(new Date('2026-12-13T18:59:00Z')), '2026-12-13');
  assert.equal(tashkentDayStart('2026-12-14').toISOString(), '2026-12-13T19:00:00.000Z');
});

test("dars kunlarini sanash (jadval bo'yicha)", () => {
  // 2026-yil dekabr: 1-dekabr seshanba
  assert.equal(monthLessonDays('2026-12', MWF).length, 13);
  assert.equal(monthLessonDays('2026-12', TTS).length, 14);
  assert.equal(monthLessonDays('2026-02', MWF).length, 12);
  assert.deepEqual(lessonDaysBetween('2026-12-14', '2026-12-20', MWF), [
    '2026-12-14',
    '2026-12-16',
    '2026-12-18',
  ]);
  assert.deepEqual(lessonDaysBetween('2026-12-20', '2026-12-14', MWF), []);
  // Jadval o'qilmasa: har kuni
  assert.equal(monthLessonDays('2026-12', new Set()).length, 31);
});

test("kun qisqartmalari: 'Se-Pay-Shan' ham 'Se-Pay-Sha' bilan bir xil o'qiladi", () => {
  assert.deepEqual([...parseDays('Se-Pay-Shan')].sort(), [2, 4, 6]);
  assert.equal(monthLessonDays('2026-12', parseDays('Se-Pay-Shan')).length, 14);
});

test('1000 ga yaxlitlash', () => {
  assert.equal(round1000(153_846), 154_000);
  assert.equal(round1000(153_499), 153_000);
  assert.equal(round1000(500), 1000);
  assert.equal(round1000(499), 0);
});

test("oylik: oy boshidan qo'shilsa to'liq narx", () => {
  const r = proratedMonthly(500_000, '2026-12', '2026-12-01', MWF);
  assert.equal(r.amount, 500_000);
  assert.equal(r.full, true);
  assert.equal(r.periodStart, '2026-12-01');
  // Oldinroq qo'shilgan bo'lsa ham to'liq (dars sonidan qat'i nazar)
  assert.equal(proratedMonthly(500_000, '2026-12', '2026-10-05', MWF).amount, 500_000);
});

test("oylik: oy o'rtasida qo'shilsa proporsional va 1000 ga yaxlitlangan", () => {
  // 14-dekabrdan: 14,16,18,21,23,25,28,30 = 8 ta dars, oyda 13 ta
  const r = proratedMonthly(500_000, '2026-12', '2026-12-14', MWF);
  assert.equal(r.coveredDays, 8);
  assert.equal(r.monthDays, 13);
  assert.equal(r.amount, round1000((500_000 * 8) / 13)); // 307 692 → 308 000
  assert.equal(r.amount, 308_000);
  assert.equal(r.periodStart, '2026-12-14');
  // Dars kuni bo'lmagan kundan qo'shilsa, keyingi darsdan hisoblanadi
  assert.equal(proratedMonthly(500_000, '2026-12', '2026-12-15', MWF).coveredDays, 7);
  // Oy oxiridan keyin
  assert.equal(proratedMonthly(500_000, '2026-12', '2027-01-02', MWF).amount, 0);
  // Oxirgi darsdan keyin qo'shilsa, 0
  assert.equal(proratedMonthly(500_000, '2026-12', '2026-12-31', MWF).amount, 0);
});

test("oylik: qolgan darslar oydagi barcha darslarga teng bo'lsa to'liq narx", () => {
  // 2026-12-01 seshanba, MWF uchun birinchi dars 2-dekabr
  const r = proratedMonthly(500_000, '2026-12', '2026-12-02', MWF);
  assert.equal(r.coveredDays, 13);
  assert.equal(r.amount, 500_000);
});

const course: CoursePricing = {
  pricingType: 'MONTHLY',
  monthlyFee: 600_000,
  lessonPrice: 50_000,
  packagePrice: 400_000,
  packageLessons: 8,
};

test('narx ustuvorligi: kurs < guruh < shaxsiy', () => {
  const noGroup = { pricingType: null, price: null, packageLessons: null };
  assert.deepEqual(resolvePricing({ course, group: noGroup }), {
    pricingType: 'MONTHLY',
    basePrice: 600_000,
    unitPrice: 600_000,
    packageLessons: null,
    source: 'COURSE',
  });

  const groupPrice = { pricingType: null, price: 550_000, packageLessons: null };
  const g = resolvePricing({ course, group: groupPrice });
  assert.equal(g.unitPrice, 550_000);
  assert.equal(g.source, 'GROUP');

  const personal = {
    price: null,
    discountPercent: 10,
    discountAmount: null,
    validFrom: '2026-12-01',
    validTo: null,
  };
  const p = resolvePricing({ course, group: groupPrice, personal });
  assert.equal(p.basePrice, 550_000);
  assert.equal(p.unitPrice, 495_000);
  assert.equal(p.source, 'PERSONAL');
});

test("guruh narx turini o'zgartirsa, kursning shu turdagi narxi olinadi", () => {
  const perLesson = resolvePricing({
    course,
    group: { pricingType: 'PER_LESSON', price: null, packageLessons: null },
  });
  assert.equal(perLesson.pricingType, 'PER_LESSON');
  assert.equal(perLesson.unitPrice, 50_000);

  const pkg = resolvePricing({
    course,
    group: { pricingType: 'PACKAGE', price: 360_000, packageLessons: 12 },
  });
  assert.equal(pkg.pricingType, 'PACKAGE');
  assert.equal(pkg.unitPrice, 360_000);
  assert.equal(pkg.packageLessons, 12);

  const pkgCourseLessons = resolvePricing({
    course,
    group: { pricingType: 'PACKAGE', price: null, packageLessons: null },
  });
  assert.equal(pkgCourseLessons.packageLessons, 8);
  assert.equal(pkgCourseLessons.unitPrice, 400_000);
});

test('shaxsiy narx: qat\'iy narx, foiz, summa va manfiy emas', () => {
  const base = { price: null, discountPercent: null, discountAmount: null, validFrom: '2026-01-01', validTo: null };
  assert.equal(applyPersonal(500_000, { ...base, price: 300_000 }), 300_000);
  assert.equal(applyPersonal(500_000, { ...base, price: 0 }), 0);
  assert.equal(applyPersonal(500_000, { ...base, discountPercent: 25 }), 375_000);
  assert.equal(applyPersonal(500_000, { ...base, discountPercent: 150 }), 0);
  assert.equal(applyPersonal(500_000, { ...base, discountAmount: 100_000 }), 400_000);
  assert.equal(applyPersonal(50_000, { ...base, discountAmount: 100_000 }), 0);
  assert.equal(applyPersonal(500_000, base), 500_000);
});

test("shaxsiy narx: sana oralig'i va eng so'nggisi tanlanadi", () => {
  const entries = [
    { id: 'a', price: 100, discountPercent: null, discountAmount: null, validFrom: '2026-01-01', validTo: '2026-06-30' },
    { id: 'b', price: 200, discountPercent: null, discountAmount: null, validFrom: '2026-05-01', validTo: null },
    {
      id: 'c',
      price: 300,
      discountPercent: null,
      discountAmount: null,
      validFrom: '2026-05-01',
      validTo: null,
      createdAt: '2026-05-02T00:00:00Z',
    },
  ];
  assert.equal(pickPersonalPrice(entries, '2025-12-31'), null);
  assert.equal(pickPersonalPrice(entries, '2026-03-01')?.id, 'a');
  // b va c bir kunda boshlanadi: keyin yaratilgani (c) ustun
  assert.equal(pickPersonalPrice(entries, '2026-05-10')?.id, 'c');
  assert.equal(pickPersonalPrice(entries, '2027-01-01')?.id, 'c');
});

test('takrorlanmas kalitlar', () => {
  assert.equal(chargeKeys.monthly('gs1', '2026-12'), 'M:gs1:2026-12');
  assert.equal(chargeKeys.lesson('s1', 'g1', '2026-12-14'), 'L:s1:g1:2026-12-14');
  assert.equal(chargeKeys.package('gs1', 2), 'P:gs1:2');
  assert.notEqual(chargeKeys.monthly('gs1', '2026-12'), chargeKeys.monthly('gs2', '2026-12'));
});

const monthlyCharge = (over: Partial<RefundableCharge> = {}): RefundableCharge => ({
  kind: 'MONTHLY',
  amount: 500_000,
  period: '2026-12',
  periodStart: '2026-12-01',
  periodEnd: '2026-12-31',
  endDate: null,
  unitPrice: 500_000,
  unitCount: 13,
  ...over,
});

test('muzlatish: muzlatilgan dars kunlari qaytariladi', () => {
  // 14-20 dekabr: 14, 16, 18 = 3 dars
  const t = refundTarget(monthlyCharge(), MWF, [{ fromDate: '2026-12-14', toDate: '2026-12-20' }]);
  assert.equal(t.FREEZE.lessons, 3);
  assert.equal(t.FREEZE.amount, round1000((500_000 * 3) / 13)); // 115 385 → 115 000
  assert.equal(t.LEAVE.amount, 0);
});

test("muzlatish yo'q bo'lsa hech narsa qaytarilmaydi", () => {
  const t = refundTarget(monthlyCharge(), MWF, []);
  assert.deepEqual(t, { FREEZE: { amount: 0, lessons: 0 }, LEAVE: { amount: 0, lessons: 0 } });
});

test("butun oy muzlatilsa to'liq summa qaytariladi (yaxlitlash qoldig'isiz)", () => {
  const t = refundTarget(monthlyCharge({ amount: 333_333, unitPrice: 333_333 }), MWF, [
    { fromDate: '2026-11-25', toDate: '2027-01-05' },
  ]);
  assert.equal(t.FREEZE.amount, 333_333);
  assert.equal(t.FREEZE.lessons, 13);
});

test('guruhdan chiqish: chiqish sanasidan keyingi darslar qaytariladi', () => {
  // 18-dekabr oxirgi kun: 21, 23, 25, 28, 30 = 5 dars qaytariladi
  const t = refundTarget(monthlyCharge({ endDate: '2026-12-18' }), MWF, []);
  assert.equal(t.LEAVE.lessons, 5);
  assert.equal(t.LEAVE.amount, round1000((500_000 * 5) / 13));
  assert.equal(t.FREEZE.amount, 0);
});

test("muzlatish + chiqish: kunlar ikki marta qaytarilmaydi, jami summadan oshmaydi", () => {
  const t = refundTarget(monthlyCharge({ endDate: '2026-12-10' }), MWF, [
    { fromDate: '2026-12-01', toDate: '2026-12-31' },
  ]);
  // 2,4,7,9 muzlatilgan (chiqishgacha), qolgan 9 kun chiqishdan keyin
  assert.equal(t.FREEZE.lessons, 4);
  assert.equal(t.LEAVE.lessons, 9);
  assert.equal(t.FREEZE.amount + t.LEAVE.amount, 500_000);
});

test("proporsional hisobda qaytarish oy narxi asosida, hisob summasidan oshmaydi", () => {
  const charge = monthlyCharge({ amount: 308_000, periodStart: '2026-12-14' });
  const t = refundTarget(charge, MWF, [{ fromDate: '2026-12-14', toDate: '2026-12-16' }]);
  assert.equal(t.FREEZE.lessons, 2);
  assert.equal(t.FREEZE.amount, round1000((500_000 * 2) / 13));
  const all = refundTarget(charge, MWF, [], );
  assert.equal(all.FREEZE.amount, 0);
  const left = refundTarget({ ...charge, endDate: '2026-12-13' }, MWF, []);
  assert.equal(left.LEAVE.amount, 308_000);
});

test('darsbay hisob: muzlatilgan yoki chiqishdan keyingi dars to\'liq qaytariladi', () => {
  const lesson: RefundableCharge = {
    kind: 'LESSON',
    amount: 50_000,
    period: '2026-12-16',
    periodStart: '2026-12-16',
    periodEnd: '2026-12-16',
    endDate: null,
    unitPrice: 50_000,
    unitCount: 1,
  };
  assert.equal(refundTarget(lesson, MWF, []).FREEZE.amount, 0);
  assert.equal(refundTarget(lesson, MWF, [{ fromDate: '2026-12-16', toDate: '2026-12-16' }]).FREEZE.amount, 50_000);
  assert.equal(refundTarget({ ...lesson, endDate: '2026-12-15' }, MWF, []).LEAVE.amount, 50_000);
  assert.equal(refundTarget({ ...lesson, endDate: '2026-12-16' }, MWF, []).LEAVE.amount, 0);
});

test("qo'lda yechilgan va paket hisoblari refundTarget'da qaytarilmaydi", () => {
  const manual: RefundableCharge = { ...monthlyCharge(), kind: 'MANUAL', endDate: '2026-12-01' };
  assert.equal(refundTarget(manual, MWF, []).LEAVE.amount, 0);
  const pkg: RefundableCharge = { ...monthlyCharge(), kind: 'PACKAGE', endDate: '2026-12-01' };
  assert.equal(refundTarget(pkg, MWF, []).LEAVE.amount, 0);
});

test('paket: kerakli paketlar soni', () => {
  assert.equal(packagesNeeded(0, 8), 1);
  assert.equal(packagesNeeded(7, 8), 1);
  assert.equal(packagesNeeded(8, 8), 2);
  assert.equal(packagesNeeded(17, 8), 3);
  assert.equal(packagesNeeded(5, 0), 1);
});

test('paket: chiqishda ishlatilmagan darslar qaytariladi', () => {
  assert.deepEqual(packageLeaveRefund(400_000, 8, 1, 3), { amount: 250_000, lessons: 5 });
  assert.deepEqual(packageLeaveRefund(400_000, 8, 1, 0), { amount: 400_000, lessons: 8 });
  assert.deepEqual(packageLeaveRefund(400_000, 8, 2, 8), { amount: 400_000, lessons: 8 });
  assert.deepEqual(packageLeaveRefund(400_000, 8, 1, 8), { amount: 0, lessons: 0 });
  // 7 ta paket, 3 ta dars qoldi: 150 000
  assert.deepEqual(packageLeaveRefund(350_000, 7, 1, 4), { amount: 150_000, lessons: 3 });
});

test('davomat: kelmagan dars sozlamaga qarab hisoblanadi', () => {
  assert.equal(shouldBillAttendance('PRESENT', false), true);
  assert.equal(shouldBillAttendance('LATE', false), true);
  assert.equal(shouldBillAttendance('ABSENT', false), false);
  assert.equal(shouldBillAttendance('ABSENT', true), true);
});

test("balans: to'lovlar minus faol hisoblar", () => {
  assert.equal(paymentCredit({ amount: 400_000, discount: 100_000, refundedAmount: 0 }), 500_000);
  assert.equal(paymentCredit({ amount: 400_000, discount: 0, refundedAmount: 150_000 }), 250_000);
  const balance = computeBalance(
    [{ amount: 300_000, discount: 0, refundedAmount: 0 }],
    [
      { amount: 500_000, status: 'ACTIVE', refunded: 115_000 },
      { amount: 200_000, status: 'CANCELLED', refunded: 0 },
    ]
  );
  assert.equal(balance, 300_000 - 385_000);
  assert.equal(computeBalance([], []), 0);
});

test("balans: hisoblash boshlanishidan oldingi eski to'lovlar kirmaydi", () => {
  const start = new Date('2026-12-10T05:00:00Z');
  assert.equal(paymentCounts({ paidAt: new Date('2026-12-11T00:00:00Z'), forMonth: '2026-10' }, start), true);
  assert.equal(paymentCounts({ paidAt: new Date('2026-12-02T00:00:00Z'), forMonth: '2026-12' }, start), true);
  assert.equal(paymentCounts({ paidAt: new Date('2026-11-05T00:00:00Z'), forMonth: '2026-11' }, start), false);
});
