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
