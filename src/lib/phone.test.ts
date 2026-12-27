import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUzPhone, normalizeOptionalUzPhone, phoneVariants, telegramContactPhone } from './phone.ts';

test('to\'g\'ri +998 raqami qabul qilinadi', () => {
  assert.deepEqual(normalizeUzPhone('+998901234567'), { ok: true, value: '+998901234567' });
});

test('bo\'sh joy, tire va qavslar olib tashlanadi', () => {
  assert.deepEqual(normalizeUzPhone('+998 (90) 123-45-67'), { ok: true, value: '+998901234567' });
});

test('+ belgisiz 998 bilan boshlangan raqam + qo\'shib qabul qilinadi', () => {
  assert.deepEqual(normalizeUzPhone('998901234567'), { ok: true, value: '+998901234567' });
});

test('9 ta raqamli mahalliy format +998 qo\'shib qabul qilinadi', () => {
  assert.deepEqual(normalizeUzPhone('901234567'), { ok: true, value: '+998901234567' });
});

test('13 ta raqamli (xato) telefon rad etiladi', () => {
  // Muammo: 13 raqamli son saqlangan edi
  const r = normalizeUzPhone('+9989012345678');
  assert.equal(r.ok, false);
});

test('qisqa raqam rad etiladi', () => {
  assert.equal(normalizeUzPhone('+99890123').ok, false);
});

test('boshqa davlat kodi rad etiladi', () => {
  assert.equal(normalizeUzPhone('+79123456789').ok, false);
});

test('harf bor raqam rad etiladi', () => {
  assert.equal(normalizeUzPhone('+998abc234567').ok, false);
});

test('bo\'sh qiymat xato beradi', () => {
  assert.equal(normalizeUzPhone('   ').ok, false);
});

test('ixtiyoriy telefon: bo\'sh bo\'lsa null, noto\'g\'ri bo\'lsa xato', () => {
  assert.deepEqual(normalizeOptionalUzPhone(''), { ok: true, value: null });
  assert.deepEqual(normalizeOptionalUzPhone(undefined), { ok: true, value: null });
  assert.equal(normalizeOptionalUzPhone('12').ok, false);
});

test("phoneVariants: chet el raqami o'zbek raqamiga aylanmaydi", () => {
  assert.deepEqual(phoneVariants('+998901234567'), ['+998901234567', '998901234567', '901234567']);
  assert.deepEqual(phoneVariants('+1 (990) 123-4567'), ['+19901234567', '19901234567']);
  assert.equal(telegramContactPhone('298123456'), '+298123456');
});
