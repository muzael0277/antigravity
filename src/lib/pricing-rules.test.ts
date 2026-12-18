import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkPrice,
  coursePriceWarnings,
  coursePricingSnapshot,
  describeFieldWarnings,
  diffPricing,
  effectivePricingView,
  formatPriceValue,
  groupPriceHints,
  groupPriceIssue,
  groupPriceWarnings,
  personalFieldValue,
  personalPriceHints,
  personalPriceWarning,
  personalResultPrice,
  priceSourceLabel,
} from './pricing-rules.ts';
import type { CoursePricing } from './billing.ts';

const MONTHLY_COURSE: CoursePricing = {
  pricingType: 'MONTHLY',
  monthlyFee: 260000,
  lessonPrice: 30000,
  packagePrice: 200000,
  packageLessons: 8,
};

test('priceSourceLabel: manba nomlari', () => {
  assert.equal(priceSourceLabel('COURSE'), 'Kurs narxi');
  assert.equal(priceSourceLabel('GROUP'), 'Guruh narxi');
  assert.equal(priceSourceLabel('PERSONAL'), 'Shaxsiy narx');
  assert.equal(priceSourceLabel(null), '—');
  assert.equal(priceSourceLabel('NOPE'), '—');
});

test('effectivePricingView: guruh narxi bo\'sh bo\'lsa kursdan meros', () => {
  const v = effectivePricingView(MONTHLY_COURSE, { pricingType: null, price: null, packageLessons: null });
  assert.equal(v.source, 'COURSE');
  assert.equal(v.price, 260000);
  assert.equal(v.coursePrice, 260000);
  assert.equal(v.type, 'MONTHLY');
});

test('effectivePricingView: guruh narxi kursni bosib o\'tadi, kurs narxi saqlanadi', () => {
  const v = effectivePricingView(MONTHLY_COURSE, { pricingType: null, price: 260, packageLessons: null });
  assert.equal(v.source, 'GROUP');
  assert.equal(v.price, 260);
  assert.equal(v.coursePrice, 260000);
});

test('effectivePricingView: guruh turi boshqa bo\'lsa shu turdagi kurs narxi olinadi', () => {
  const v = effectivePricingView(MONTHLY_COURSE, { pricingType: 'PER_LESSON', price: null, packageLessons: null });
  assert.equal(v.type, 'PER_LESSON');
  assert.equal(v.price, 30000);
  assert.equal(v.coursePrice, 30000);
  const p = effectivePricingView(MONTHLY_COURSE, { pricingType: 'PACKAGE', price: null, packageLessons: 12 });
  assert.equal(p.price, 200000);
  assert.equal(p.lessons, 12);
});

test("checkPrice: 260 → 260 000 deb taxmin qiladi va tasdiq talab qiladi", () => {
  const w = checkPrice({ value: 260, base: 260000 });
  assert.ok(w);
  assert.equal(w.kind, 'LIKELY_THOUSANDS');
  assert.equal(w.needsConfirm, true);
  assert.equal(w.suggested, 260000);
  assert.match(w.message, /260 000/);
});

test('checkPrice: 0 so\'m tasdiq talab qiladi', () => {
  const w = checkPrice({ value: 0, base: 260000 });
  assert.equal(w?.kind, 'ZERO');
  assert.equal(w?.needsConfirm, true);
});

test('checkPrice: oddiy chegirma ogohlantiradi, lekin tasdiq talab qilmaydi', () => {
  const w = checkPrice({ value: 100000, base: 260000 });
  assert.equal(w?.kind, 'BIG_DIFFERENCE');
  assert.equal(w?.needsConfirm, false);
  assert.match(w!.message, /62% past/);
});

test('checkPrice: yuqori farq ham ogohlantiradi', () => {
  const w = checkPrice({ value: 600000, base: 260000 });
  assert.equal(w?.kind, 'BIG_DIFFERENCE');
  assert.equal(w?.needsConfirm, false);
  assert.match(w!.message, /yuqori/);
});

test('checkPrice: 10 barobar farq (ortiqcha nol) tasdiq talab qiladi', () => {
  const w = checkPrice({ value: 2600000, base: 260000 });
  assert.equal(w?.kind, 'BIG_DIFFERENCE');
  assert.equal(w?.needsConfirm, true);
  const low = checkPrice({ value: 26000, base: 260000 });
  assert.equal(low?.needsConfirm, true);
});

test('checkPrice: normal narx va yaqin qiymatlar ogohlantirilmaydi', () => {
  assert.equal(checkPrice({ value: 260000, base: 260000 }), null);
  assert.equal(checkPrice({ value: 240000, base: 260000 }), null);
  assert.equal(checkPrice({ value: 400000, base: 260000 }), null);
  assert.equal(checkPrice({ value: 150000 }), null);
});

test('checkPrice: chegaralar (0,5 va 2 barobar)', () => {
  assert.equal(checkPrice({ value: 130000, base: 260000 })?.kind, 'BIG_DIFFERENCE');
  assert.equal(checkPrice({ value: 520000, base: 260000 })?.kind, 'BIG_DIFFERENCE');
  assert.equal(checkPrice({ value: 130001, base: 260000 }), null);
  assert.equal(checkPrice({ value: 519999, base: 260000 }), null);
});

test('checkPrice: qiymat yo\'q yoki asos 0 bo\'lsa taqqoslanmaydi', () => {
  assert.equal(checkPrice({ value: null, base: 260000 }), null);
  assert.equal(checkPrice({ value: undefined }), null);
  assert.equal(checkPrice({ value: 50000, base: 0 }), null);
  assert.equal(checkPrice({ value: 50000, base: null }), null);
});

test('checkPrice: asos nomi xabarda ishlatiladi', () => {
  const w = checkPrice({ value: 100000, base: 260000, baseLabel: 'oldingi narx' });
  assert.match(w!.message, /oldingi narxdan/);
});

test('groupPriceIssue: meros guruh uchun muammo yo\'q', () => {
  assert.equal(groupPriceIssue(MONTHLY_COURSE, { pricingType: null, price: null, packageLessons: null }), null);
});

test('groupPriceIssue: 260 vs 260000 (asl kuzatuv) aniqlanadi', () => {
  const w = groupPriceIssue(MONTHLY_COURSE, { pricingType: null, price: 260, packageLessons: null });
  assert.equal(w?.kind, 'LIKELY_THOUSANDS');
  assert.equal(w?.suggested, 260000);
});

test("groupPriceIssue: guruh turi kursdagi mos narxi yo'q turga o'zgarsa taqqoslanmaydi", () => {
  const noLesson: CoursePricing = { ...MONTHLY_COURSE, lessonPrice: null };
  const w = groupPriceIssue(noLesson, { pricingType: 'PER_LESSON', price: 40000, packageLessons: null });
  assert.equal(w, null);
});

test('diffPricing: faqat o\'zgargan va berilgan maydonlar', () => {
  const d = diffPricing(
    { monthlyFee: 260000, lessonPrice: 30000, pricingType: 'MONTHLY' },
    { monthlyFee: 300000, lessonPrice: 30000 }
  );
  assert.deepEqual(d, [{ field: 'monthlyFee', oldValue: '260000', newValue: '300000' }]);
});

test('diffPricing: null, undefined va bo\'sh qator bir xil hisoblanadi', () => {
  assert.deepEqual(diffPricing({ price: null }, { price: '' }), []);
  assert.deepEqual(diffPricing({ price: undefined }, { price: null }), []);
  assert.deepEqual(diffPricing({ price: 100 }, { price: '100' }), []);
});

test('diffPricing: meros narxga qaytish (guruh narxi olib tashlandi)', () => {
  const d = diffPricing({ price: 260 }, { price: null });
  assert.deepEqual(d, [{ field: 'price', oldValue: '260', newValue: null }]);
});

test("diffPricing: bir nechta maydon tartibi barqaror", () => {
  const d = diffPricing(
    { pricingType: 'MONTHLY', packageLessons: 8, price: 1 },
    { price: 2, packageLessons: 12, pricingType: 'PACKAGE' }
  );
  assert.deepEqual(
    d.map((x) => x.field),
    ['pricingType', 'packageLessons', 'price']
  );
});

test('formatPriceValue: tur, pul va bo\'sh qiymat', () => {
  assert.equal(formatPriceValue('pricingType', 'PER_LESSON'), 'Har bir dars uchun');
  assert.equal(formatPriceValue('monthlyFee', '260000'), "260 000 so'm");
  assert.equal(formatPriceValue('packageLessons', '8'), '8 ta');
  assert.equal(formatPriceValue('price', null), '—');
});

test('groupPriceHints: bo\'sh narx kursdan meros bo\'lishini ko\'rsatadi', () => {
  const h = groupPriceHints(MONTHLY_COURSE, { pricingType: '', price: '' });
  assert.match(h.help!, /kurs narxi qo'llanadi: 260 000 so'm/);
  assert.equal(h.warn, null);
});

test("groupPriceHints: narx turi tanlansa shu turdagi kurs narxi ko'rsatiladi", () => {
  const h = groupPriceHints(MONTHLY_COURSE, { pricingType: 'PER_LESSON', price: '' });
  assert.match(h.help!, /30 000 so'm/);
});

test('groupPriceHints: kursda narx yo\'q bo\'lsa guruh narxini kiritish so\'raladi', () => {
  const noLesson: CoursePricing = { ...MONTHLY_COURSE, lessonPrice: null };
  const h = groupPriceHints(noLesson, { pricingType: 'PER_LESSON', price: '' });
  assert.match(h.help!, /belgilanmagan/);
});

test("groupPriceHints: 260 yozilsa ogohlantiradi (kursni bosib o'tishi ham aytiladi)", () => {
  const h = groupPriceHints(MONTHLY_COURSE, { pricingType: '', price: '260' });
  assert.match(h.help!, /bosib o'tadi/);
  assert.equal(h.warn?.kind, 'LIKELY_THOUSANDS');
  assert.equal(h.warn?.suggested, 260000);
});

test('groupPriceHints: bo\'shliqli kiritish ("260 000") to\'g\'ri o\'qiladi', () => {
  const h = groupPriceHints(MONTHLY_COURSE, { pricingType: '', price: '260 000' });
  assert.equal(h.warn, null);
});

test('groupPriceHints: kurs yo\'q bo\'lsa hech narsa ko\'rsatilmaydi', () => {
  assert.deepEqual(groupPriceHints(undefined, { price: '260' }), { help: null, warn: null });
});

test('groupPriceWarnings: yangi guruhda 260 tasdiq talab qiladi', () => {
  const w = groupPriceWarnings({
    course: MONTHLY_COURSE,
    next: { pricingType: null, price: 260, packageLessons: null },
  });
  assert.equal(w.length, 1);
  assert.equal(w[0].field, 'price');
  assert.equal(w[0].needsConfirm, true);
});

test('groupPriceWarnings: meros narx (null) uchun ogohlantirish yo\'q', () => {
  const w = groupPriceWarnings({
    course: MONTHLY_COURSE,
    next: { pricingType: null, price: null, packageLessons: null },
  });
  assert.deepEqual(w, []);
});

test('groupPriceWarnings: tahrirda narx o\'zgarmasa eski shubhali narx qayta so\'ralmaydi', () => {
  const same = { pricingType: null, price: 260, packageLessons: null } as const;
  assert.deepEqual(groupPriceWarnings({ course: MONTHLY_COURSE, next: same, prev: same }), []);
});

test('groupPriceWarnings: kurs almashsa narx qayta tekshiriladi', () => {
  const same = { pricingType: null, price: 260, packageLessons: null } as const;
  const w = groupPriceWarnings({ course: MONTHLY_COURSE, next: same, prev: same, courseChanged: true });
  assert.equal(w.length, 1);
});

test('groupPriceWarnings: narx turi o\'zgarsa qayta tekshiriladi', () => {
  const w = groupPriceWarnings({
    course: MONTHLY_COURSE,
    next: { pricingType: 'PER_LESSON', price: 260, packageLessons: null },
    prev: { pricingType: null, price: 260, packageLessons: null },
  });
  assert.equal(w.length, 1);
});

test('coursePriceWarnings: yangi kursda 260 oylik narx tasdiq talab qiladi', () => {
  const w = coursePriceWarnings({ next: { ...MONTHLY_COURSE, monthlyFee: 260 } });
  assert.equal(w.length, 1);
  assert.equal(w[0].field, 'monthlyFee');
  assert.equal(w[0].kind, 'LIKELY_THOUSANDS');
});

test("coursePriceWarnings: faqat tanlangan turdagi narx tekshiriladi (boshqa maydon 0 bo'lsa jim)", () => {
  const perLesson: CoursePricing = { pricingType: 'PER_LESSON', monthlyFee: 0, lessonPrice: 30000, packagePrice: null, packageLessons: null };
  assert.deepEqual(coursePriceWarnings({ next: perLesson }), []);
});

test('coursePriceWarnings: tahrirda narx o\'zgarmasa so\'ralmaydi', () => {
  const cheap = { ...MONTHLY_COURSE, monthlyFee: 500 };
  assert.deepEqual(coursePriceWarnings({ next: cheap, prev: cheap }), []);
});

test('coursePriceWarnings: tahrirda 10 barobar o\'zgarish tasdiq talab qiladi', () => {
  const w = coursePriceWarnings({ next: { ...MONTHLY_COURSE, monthlyFee: 2600000 }, prev: MONTHLY_COURSE });
  assert.equal(w[0].kind, 'BIG_DIFFERENCE');
  assert.equal(w[0].needsConfirm, true);
  assert.match(w[0].message, /oldingi narx/);
});

test('coursePriceWarnings: tur o\'zgarsa eski narx bilan solishtirilmaydi', () => {
  const next: CoursePricing = { ...MONTHLY_COURSE, pricingType: 'PER_LESSON', lessonPrice: 30000 };
  assert.deepEqual(coursePriceWarnings({ next, prev: MONTHLY_COURSE }), []);
});

test("checkPrice: taqqoslash bazasi o'zi xato (< 1000) bo'lsa, u bilan solishtirilmaydi", () => {
  assert.equal(checkPrice({ value: 260000, base: 260 }), null);
  assert.equal(checkPrice({ value: 2600000, base: 500 }), null);
  // Baza real bo'lsa qoida avvalgidek ishlaydi
  assert.equal(checkPrice({ value: 2600000, base: 260000 })?.needsConfirm, true);
});

test("coursePriceWarnings: 260 → 260 000 to'g'rilash (ming xatosini tuzatish) tasdiq so'ramaydi", () => {
  const typo = { ...MONTHLY_COURSE, monthlyFee: 260 };
  assert.deepEqual(coursePriceWarnings({ next: MONTHLY_COURSE, prev: typo }), []);
  // Yangi qiymat yana shubhali bo'lsa, ogohlantirish qoladi
  const again = coursePriceWarnings({ next: { ...MONTHLY_COURSE, monthlyFee: 500 }, prev: typo });
  assert.equal(again[0].kind, 'LIKELY_THOUSANDS');
});

test("groupPriceIssue: kurs narxi xato (< 1000) bo'lsa, to'g'ri guruh narxi shubhali deyilmaydi", () => {
  const typoCourse: CoursePricing = { ...MONTHLY_COURSE, monthlyFee: 260 };
  assert.equal(groupPriceIssue(typoCourse, { pricingType: null, price: 260000, packageLessons: null }), null);
});

test("personalResultPrice: narx, foiz va summa chegirmasidan keyingi narx (0 dan past emas)", () => {
  assert.equal(personalResultPrice('PRICE', 150000, 260000), 150000);
  assert.equal(personalResultPrice('PERCENT', 20, 260000), 208000);
  assert.equal(personalResultPrice('AMOUNT', 60000, 260000), 200000);
  assert.equal(personalResultPrice('AMOUNT', 300000, 260000), 0);
  assert.equal(personalResultPrice('PERCENT', 100, 260000), 0);
});

test("personalPriceWarning: qat'iy narx guruh narxi bilan bir xil qoidada tekshiriladi", () => {
  const thousands = personalPriceWarning({ mode: 'PRICE', value: 260, base: 260000 });
  assert.equal(thousands?.kind, 'LIKELY_THOUSANDS');
  assert.equal(thousands?.needsConfirm, true);
  assert.equal(thousands?.suggested, 260000);
  const free = personalPriceWarning({ mode: 'PRICE', value: 0, base: 260000 });
  assert.equal(free?.kind, 'ZERO');
  assert.match(free?.message ?? '', /o'quvchiga hisob yozilmaydi/);
  assert.equal(personalPriceWarning({ mode: 'PRICE', value: 2600000, base: 260000 })?.needsConfirm, true);
  assert.equal(personalPriceWarning({ mode: 'PRICE', value: 200000, base: 260000 }), null);
  // Past narx ogohlantiradi, lekin to'xtatmaydi
  assert.equal(personalPriceWarning({ mode: 'PRICE', value: 100000, base: 260000 })?.needsConfirm, false);
});

test("personalPriceWarning: oddiy chegirma ogohlantirilmaydi, 100% yoki 90% dan ko'pi tasdiq talab qiladi", () => {
  assert.equal(personalPriceWarning({ mode: 'PERCENT', value: 20, base: 260000 }), null);
  assert.equal(personalPriceWarning({ mode: 'PERCENT', value: 50, base: 260000 }), null);
  assert.equal(personalPriceWarning({ mode: 'AMOUNT', value: 50000, base: 260000 }), null);
  const full = personalPriceWarning({ mode: 'PERCENT', value: 100, base: 260000 });
  assert.equal(full?.kind, 'ZERO');
  assert.equal(full?.needsConfirm, true);
  const tooMuch = personalPriceWarning({ mode: 'PERCENT', value: 95, base: 260000 });
  assert.equal(tooMuch?.kind, 'BIG_DIFFERENCE');
  assert.equal(tooMuch?.needsConfirm, true);
  assert.match(tooMuch?.message ?? '', /13 000/);
  assert.equal(personalPriceWarning({ mode: 'PERCENT', value: 90, base: 260000 })?.needsConfirm, true);
  assert.equal(personalPriceWarning({ mode: 'PERCENT', value: 89, base: 260000 }), null);
  assert.equal(personalPriceWarning({ mode: 'AMOUNT', value: 300000, base: 260000 })?.kind, 'ZERO');
});

test("personalPriceWarning: baza yoki qiymat noma'lum bo'lsa chegirma uchun jim", () => {
  assert.equal(personalPriceWarning({ mode: 'PERCENT', value: 100, base: null }), null);
  assert.equal(personalPriceWarning({ mode: 'AMOUNT', value: 100, base: 0 }), null);
  assert.equal(personalPriceWarning({ mode: 'NOPE', value: 5, base: 260000 }), null);
  assert.equal(personalPriceWarning({ mode: 'PRICE', value: Number.NaN, base: 260000 }), null);
  assert.equal(personalPriceWarning({ mode: 'PRICE', value: null, base: 260000 }), null);
});

test("describeFieldWarnings: shaxsiy narx yorlig'i", () => {
  const w = personalPriceWarning({ mode: 'PRICE', value: 260, base: 260000 });
  assert.ok(w);
  assert.match(describeFieldWarnings([{ ...w, field: 'personalPrice' }]), /^Shaxsiy narx: 260 so'm juda kam/);
});

test("coursePricingSnapshot: faqat tanlangan turdagi narx maydoni olinadi", () => {
  assert.deepEqual(coursePricingSnapshot(MONTHLY_COURSE), { pricingType: 'MONTHLY', monthlyFee: 260000 });
  assert.deepEqual(coursePricingSnapshot({ ...MONTHLY_COURSE, pricingType: 'PER_LESSON' }), {
    pricingType: 'PER_LESSON',
    lessonPrice: 30000,
  });
  assert.deepEqual(coursePricingSnapshot({ ...MONTHLY_COURSE, pricingType: 'PACKAGE' }), {
    pricingType: 'PACKAGE',
    packagePrice: 200000,
    packageLessons: 8,
  });
});

test("coursePricingSnapshot + diffPricing: turi o'zgarsa tarixga faqat tegishli maydonlar tushadi", () => {
  const before = { ...MONTHLY_COURSE, lessonPrice: null };
  const after: CoursePricing = { ...MONTHLY_COURSE, pricingType: 'PER_LESSON', lessonPrice: 30000 };
  const d = diffPricing(before, coursePricingSnapshot(after));
  assert.deepEqual(
    d.map((x) => [x.field, x.oldValue, x.newValue]),
    [
      ['pricingType', 'MONTHLY', 'PER_LESSON'],
      ['lessonPrice', null, '30000'],
    ]
  );
});

test('describeFieldWarnings: maydon nomi bilan birlashtiradi', () => {
  const w = coursePriceWarnings({ next: { ...MONTHLY_COURSE, monthlyFee: 260 } });
  assert.match(describeFieldWarnings(w), /^Oylik narx: 260 so'm juda kam/);
});

test("personalPriceWarning: qat'iy narx 0 xabari yorliq bilan takrorlanmaydi", () => {
  const w = personalPriceWarning({ mode: 'PRICE', value: 0, base: 260000 });
  assert.ok(w);
  assert.equal(describeFieldWarnings([{ ...w, field: 'personalPrice' }]), "Shaxsiy narx: Narx 0 so'm: o'quvchiga hisob yozilmaydi (bepul).");
});

test("personalFieldValue: so'mda faqat raqamlar, foizda oddiy son", () => {
  assert.equal(personalFieldValue('PRICE', '260 000'), 260000);
  assert.equal(personalFieldValue('AMOUNT', '50000'), 50000);
  // so'm maydoni ekranda faqat raqam ko'rsatadi: "12.5" → "125"
  assert.equal(personalFieldValue('PRICE', '12.5'), 125);
  assert.equal(personalFieldValue('PERCENT', '12.5'), 12.5);
  assert.equal(personalFieldValue('PERCENT', '20'), 20);
  assert.equal(personalFieldValue('PERCENT', ''), null);
  assert.equal(personalFieldValue('PRICE', '   '), null);
  assert.equal(personalFieldValue('PRICE', null), null);
  assert.equal(personalFieldValue('PERCENT', 'abc'), null);
  assert.equal(personalFieldValue('PERCENT', '-5'), null);
  // 10 xonadan uzun son (Postgres INT chegarasi)
  assert.equal(personalFieldValue('PRICE', '12345678901'), null);
});

test("personalPriceHints: guruh narxi noma'lum bo'lsa jim", () => {
  assert.deepEqual(personalPriceHints({ mode: 'PRICE', value: '260', base: null }), { help: null, warn: null });
  assert.deepEqual(personalPriceHints({ mode: 'PERCENT', value: '20', base: 0 }), { help: null, warn: null });
});

test("personalPriceHints: qiymat yozilmagan bo'lsa faqat chegirmasiz narx ko'rsatiladi", () => {
  const h = personalPriceHints({ mode: 'PERCENT', value: '', base: 260000 });
  assert.equal(h.help, "Chegirmasiz narx: 260 000 so'm");
  assert.equal(h.warn, null);
});

test('personalPriceHints: oddiy chegirmada natija narx ko\'rsatiladi, ogohlantirish yo\'q', () => {
  const pct = personalPriceHints({ mode: 'PERCENT', value: '20', base: 260000 });
  assert.equal(pct.help, "Chegirmadan keyin narx: 208 000 so'm (chegirmasiz 260 000 so'm)");
  assert.equal(pct.warn, null);
  const amt = personalPriceHints({ mode: 'AMOUNT', value: '60000', base: 260000 });
  assert.equal(amt.help, "Chegirmadan keyin narx: 200 000 so'm (chegirmasiz 260 000 so'm)");
  assert.equal(amt.warn, null);
});

test("personalPriceHints: 100% va 90% dan ko'p chegirma ogohlantiradi", () => {
  const full = personalPriceHints({ mode: 'PERCENT', value: '100', base: 260000 });
  assert.match(full.warn ?? '', /0 so'm bo'ladi/);
  const big = personalPriceHints({ mode: 'PERCENT', value: '95', base: 260000 });
  assert.match(big.warn ?? '', /90% dan ko'p/);
  const amt = personalPriceHints({ mode: 'AMOUNT', value: '300000', base: 260000 });
  assert.match(amt.warn ?? '', /0 so'm bo'ladi/);
});

test("personalPriceHints: foiz 100 dan oshsa alohida xabar (0 so'm demaydi)", () => {
  const h = personalPriceHints({ mode: 'PERCENT', value: '150', base: 260000 });
  assert.equal(h.warn, 'Chegirma foizi 100 dan oshmasin.');
  assert.equal(h.help, "Chegirmasiz narx: 260 000 so'm");
});

test("personalPriceHints: qat'iy narx 260 ming xatosi sifatida ogohlantiriladi, 260 000 jim", () => {
  const typo = personalPriceHints({ mode: 'PRICE', value: '260', base: 260000 });
  assert.match(typo.warn ?? '', /260 so'm juda kam/);
  assert.equal(typo.help, "Chegirmasiz narx: 260 000 so'm");
  assert.equal(personalPriceHints({ mode: 'PRICE', value: '260000', base: 260000 }).warn, null);
  assert.equal(personalPriceHints({ mode: 'PRICE', value: '200000', base: 260000 }).warn, null);
  const zero = personalPriceHints({ mode: 'PRICE', value: '0', base: 260000 });
  assert.match(zero.warn ?? '', /^Narx 0 so'm/);
});

test("personalPriceHints: foiz rejimida o'nlik son ham o'qiladi, lekin so'mda faqat raqamlar", () => {
  const pct = personalPriceHints({ mode: 'PERCENT', value: '12.5', base: 260000 });
  assert.equal(pct.help, "Chegirmadan keyin narx: 227 500 so'm (chegirmasiz 260 000 so'm)");
  // So'm rejimiga o'tilganda maydon "125" ko'rsatadi, ogohlantirish ham shunga qarab
  const money = personalPriceHints({ mode: 'PRICE', value: '12.5', base: 260000 });
  assert.match(money.warn ?? '', /125 so'm juda kam/);
});
