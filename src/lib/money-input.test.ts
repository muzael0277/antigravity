import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  caretAfterDigits,
  digitsBeforeCaret,
  digitsOnly,
  formatMoney,
  formatMoneyDigits,
  parseMoneyInput,
} from './money-input.ts';

test("digitsOnly: bo'shliq, vergul va harflarni olib tashlaydi", () => {
  assert.equal(digitsOnly('260 000'), '260000');
  assert.equal(digitsOnly("260,000 so'm"), '260000');
  assert.equal(digitsOnly(''), '');
  assert.equal(digitsOnly('abc'), '');
});

test('formatMoneyDigits: ming ajratgich', () => {
  assert.equal(formatMoneyDigits('260'), '260');
  assert.equal(formatMoneyDigits('1000'), '1 000');
  assert.equal(formatMoneyDigits('260000'), '260 000');
  assert.equal(formatMoneyDigits('1234567'), '1 234 567');
  assert.equal(formatMoneyDigits('2000000000'), '2 000 000 000');
});

test("formatMoneyDigits: bosh nollar olib tashlanadi, yagona 0 qoladi", () => {
  assert.equal(formatMoneyDigits('0260'), '260');
  assert.equal(formatMoneyDigits('0'), '0');
  assert.equal(formatMoneyDigits('000'), '0');
  assert.equal(formatMoneyDigits(''), '');
});

test("formatMoney: butun so'mni ko'rsatadi (muhitga bog'liq emas)", () => {
  assert.equal(formatMoney(260000), '260 000');
  assert.equal(formatMoney(260), '260');
  assert.equal(formatMoney(0), '0');
  assert.equal(formatMoney(-1500), '-1 500');
  assert.equal(formatMoney(1234.6), '1 235');
  assert.equal(formatMoney(Number.NaN), '0');
});

test('parseMoneyInput: ekrandagi matndan son', () => {
  assert.equal(parseMoneyInput('260 000'), 260000);
  assert.equal(parseMoneyInput('260,000'), 260000);
  assert.equal(parseMoneyInput('0'), 0);
  assert.equal(parseMoneyInput(''), null);
  assert.equal(parseMoneyInput("so'm"), null);
});

test("parseMoneyInput: 10 xonadan uzun qiymat rad etiladi", () => {
  assert.equal(parseMoneyInput('2000000000'), 2000000000);
  assert.equal(parseMoneyInput('20000000000'), null);
});

test('kursor: formatlashdan keyin raqamlar soni saqlanadi', () => {
  const raw = '2601000';
  const caret = 4; // "2601|000"
  const count = digitsBeforeCaret(raw, caret);
  assert.equal(count, 4);
  const shown = formatMoneyDigits(raw);
  assert.equal(shown, '2 601 000');
  const pos = caretAfterDigits(shown, count);
  assert.equal(shown.slice(0, pos), '2 601');
});

test('kursor: chegara holatlari', () => {
  assert.equal(caretAfterDigits('260 000', 0), 0);
  assert.equal(caretAfterDigits('260 000', 3), 3);
  assert.equal(caretAfterDigits('260 000', 4), 5);
  assert.equal(caretAfterDigits('260 000', 99), 7);
  assert.equal(digitsBeforeCaret('260 000', 5), 4);
  assert.equal(digitsBeforeCaret('260 000', -3), 0);
});
