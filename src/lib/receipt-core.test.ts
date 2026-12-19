import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReceiptHtml,
  escapeHtml,
  formatMoneyPlain,
  formatMonthUz,
  formatReceiptNumber,
  formatTashkentDateTime,
  maskPhone,
  nextReceiptNumber,
} from './receipt-core.ts';

const base = {
  centerName: 'Genius <Land>',
  centerPhone: '+998 99 000 00 00',
  studentName: 'Ali Valiyev',
  studentPhone: '+998901234567',
  amount: 450000,
  discount: 50000,
  method: 'CASH',
  forMonth: '2026-12',
  paidAt: '2026-12-15T15:14:00.000Z',
  cashierName: 'Kassir',
};

test('receipt number is zero padded', () => {
  assert.equal(formatReceiptNumber(7), '000007');
  assert.equal(formatReceiptNumber(1234567), '1234567');
});

test('next number starts at 1 and increments', () => {
  assert.equal(nextReceiptNumber(null), 1);
  assert.equal(nextReceiptNumber(0), 1);
  assert.equal(nextReceiptNumber(41), 42);
});

test('money uses plain spaces', () => {
  assert.equal(formatMoneyPlain(1250000), '1 250 000');
  assert.equal(formatMoneyPlain(900), '900');
  assert.equal(formatMoneyPlain(-15000), '-15 000');
});

test('date is shown in Tashkent time', () => {
  assert.equal(formatTashkentDateTime('2026-12-15T15:14:00.000Z'), '15.12.2026 20:14');
  assert.equal(formatTashkentDateTime('2026-12-31T20:30:00.000Z'), '01.01.2027 01:30');
  assert.equal(formatTashkentDateTime('nope'), '');
});

test('month label', () => {
  assert.equal(formatMonthUz('2026-12'), 'Dekabr 2026');
  assert.equal(formatMonthUz('bad'), 'bad');
});

test('phone is masked', () => {
  assert.equal(maskPhone('+998901234567'), '+998 90 *** ** 67');
  assert.equal(maskPhone(null), '');
  assert.equal(maskPhone('123'), '');
});

test('html escapes user text and contains key fields', () => {
  assert.equal(escapeHtml(`<a href="x">'&`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
  const html = buildReceiptHtml({ number: 12, data: base });
  assert.ok(html.includes('Genius &lt;Land&gt;'));
  assert.ok(!html.includes('<Land>'));
  assert.ok(html.includes('№ 000012'));
  assert.ok(html.includes('450 000 so'));
  assert.ok(html.includes('Chegirma'));
  assert.ok(html.includes('Dekabr 2026'));
  assert.ok(html.includes('size:80mm'));
  assert.ok(!html.includes('NUSXA'));
});

test("bo'lingan to'lov cheki: har bir usul va maqsad alohida qator, jami bitta", () => {
  const html = buildReceiptHtml({
    number: 21,
    data: {
      ...base,
      amount: 550000,
      discount: 0,
      method: 'CASH',
      lines: [
        { amount: 300000, method: 'CASH', purpose: 'TUITION', groupName: 'Ingliz tili A1' },
        { amount: 200000, method: 'UZUM', purpose: 'TUITION' },
        { amount: 50000, method: 'OTHER', methodLabel: 'Humo <karta>', purpose: 'BOOKS' },
      ],
    },
  });
  assert.ok(html.includes('Naqd — Ingliz tili A1'));
  assert.ok(html.includes('Uzum'));
  assert.ok(html.includes('Humo &lt;karta&gt; (Kitob va materiallar)'));
  assert.ok(!html.includes('Humo <karta>'));
  assert.ok(html.includes('300 000 so'));
  assert.ok(html.includes('550 000 so')); // TO'LANDI jami
  assert.ok(!html.includes(escapeHtml("To'lov usuli")));
});

test("bitta to'lov: o'z nomi, maqsad va guruh ko'rsatiladi; eski chek (maydonlarsiz) o'zgarmaydi", () => {
  const custom = buildReceiptHtml({
    number: 5,
    data: {
      ...base,
      method: 'OTHER',
      methodLabel: 'Apelsin',
      purpose: 'EXAM',
      lines: [{ amount: 450000, method: 'OTHER', methodLabel: 'Apelsin', purpose: 'EXAM', groupName: 'IELTS' }],
    },
  });
  assert.ok(custom.includes('Apelsin'));
  assert.ok(custom.includes('Imtihon'));
  assert.ok(custom.includes('IELTS'));
  const legacy = buildReceiptHtml({ number: 6, data: base });
  assert.ok(legacy.includes(escapeHtml("To'lov usuli")));
  assert.ok(legacy.includes('Naqd'));
  assert.ok(!legacy.includes('Maqsad'));
  assert.ok(legacy.includes("TO'LOV CHEKI"));
});

test("qaytarish cheki: sarlavha, manfiy summa, asl to'lov va sabab", () => {
  const html = buildReceiptHtml({
    number: 30,
    data: {
      ...base,
      kind: 'REFUND',
      amount: 120000,
      discount: 0,
      method: 'CARD',
      cashierName: 'Kassir',
      refund: { reason: 'Guruh yopildi <b>', originalNumber: 12, originalAmount: 450000 },
    },
  });
  assert.ok(html.includes('QAYTARISH CHEKI № 000030'));
  assert.ok(!html.includes("TO'LOV CHEKI"));
  assert.ok(html.includes('QAYTARILDI'));
  assert.ok(html.includes('-120 000 so'));
  assert.ok(html.includes('450 000 so')); // asl to'lov
  assert.ok(html.includes('000012')); // asl chek raqami
  assert.ok(html.includes('Sabab: Guruh yopildi &lt;b&gt;'));
  assert.ok(html.includes('Qaytardi: Kassir'));
  assert.ok(!html.includes(escapeHtml("TO'LANDI")));
  assert.ok(!html.includes('Chegirma'));
});

test("bekor qilingan to'lov cheki: banner chiqadi (voided va eski paymentDeleted ikkalasi ham)", () => {
  assert.ok(buildReceiptHtml({ number: 1, data: base, voided: true }).includes('BEKOR QILINGAN'));
  assert.ok(buildReceiptHtml({ number: 1, data: base, paymentDeleted: true }).includes('BEKOR QILINGAN'));
  assert.ok(!buildReceiptHtml({ number: 1, data: base }).includes('BEKOR QILINGAN'));
});

test('copy, refund and cancelled marks', () => {
  const html = buildReceiptHtml({
    number: 3,
    data: { ...base, discount: 0 },
    copy: true,
    refundedAmount: 100000,
    paymentDeleted: true,
  });
  assert.ok(html.includes('NUSXA'));
  assert.ok(html.includes('-100 000'));
  assert.ok(html.includes('BEKOR QILINGAN'));
  assert.ok(!html.includes('Chegirma'));
});
