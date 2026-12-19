import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  displayCustomValue,
  parseFieldDef,
  sanitizeStored,
  slugifyKey,
  uniqueKey,
  validateCustomValues,
  type CustomFieldDefLike,
} from './custom-fields.ts';

const def = (over: Partial<CustomFieldDefLike> & { key: string }): CustomFieldDefLike => ({
  label: over.key,
  type: 'TEXT',
  options: [],
  required: false,
  isActive: true,
  ...over,
});

const DEFS: CustomFieldDefLike[] = [
  def({ key: 'maktab', label: 'Maktab', type: 'TEXT' }),
  def({ key: 'ball', label: 'Kirish bali', type: 'NUMBER' }),
  def({ key: 'tugilgan', label: 'Sana', type: 'DATE' }),
  def({ key: 'daraja', label: 'Daraja', type: 'SELECT', options: ['A1', 'A2', 'B1'] }),
  def({ key: 'majburiy', label: 'Majburiy maydon', type: 'TEXT', required: true }),
  def({ key: 'eski', label: 'Eski', type: 'TEXT', isActive: false }),
];

test("slugifyKey: apostrof tashlanadi, bo'shliq pastki chiziqqa aylanadi", () => {
  assert.equal(slugifyKey("O'quv markazi"), 'oquv_markazi');
  assert.equal(slugifyKey('Maktab  turi'), 'maktab_turi');
  assert.equal(slugifyKey('G‘oya №1'), 'goya_1');
  assert.equal(slugifyKey('7-sinf'), 'f_7_sinf');
  assert.equal(slugifyKey('Школа'), 'field');
  assert.equal(slugifyKey('   '), 'field');
  assert.ok(slugifyKey('a'.repeat(80)).length <= 30);
});

test('uniqueKey: band kalitga son qo\'shiladi va 30 belgidan oshmaydi', () => {
  assert.equal(uniqueKey('maktab', new Set()), 'maktab');
  assert.equal(uniqueKey('maktab', new Set(['maktab'])), 'maktab_2');
  assert.equal(uniqueKey('maktab', new Set(['maktab', 'maktab_2'])), 'maktab_3');
  const long = 'a'.repeat(30);
  const k = uniqueKey(long, new Set([long]));
  assert.ok(k.length <= 30);
  assert.notEqual(k, long);
});

test('parseFieldDef: yaratish', () => {
  const r = parseFieldDef({ label: '  Maktab   turi ', type: 'TEXT', required: true }, { partial: false });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.data.label, 'Maktab turi');
    assert.equal(r.data.type, 'TEXT');
    assert.equal(r.data.required, true);
    assert.deepEqual(r.data.options, undefined);
  }
});

test("parseFieldDef: standart tur TEXT, qisqa nom va noto'g'ri tur rad etiladi", () => {
  const r = parseFieldDef({ label: 'Izoh' }, { partial: false });
  assert.equal(r.ok && r.data.type, 'TEXT');
  assert.equal(parseFieldDef({ label: 'A' }, { partial: false }).ok, false);
  assert.equal(parseFieldDef({}, { partial: false }).ok, false);
  assert.equal(parseFieldDef({ label: 'Izoh', type: 'BLOB' }, { partial: false }).ok, false);
  assert.equal(parseFieldDef({ label: 'x'.repeat(61) }, { partial: false }).ok, false);
});

test("parseFieldDef: SELECT uchun kamida 2 ta noyob variant kerak", () => {
  assert.equal(parseFieldDef({ label: 'Daraja', type: 'SELECT' }, { partial: false }).ok, false);
  assert.equal(parseFieldDef({ label: 'Daraja', type: 'SELECT', options: ['A1'] }, { partial: false }).ok, false);
  assert.equal(parseFieldDef({ label: 'Daraja', type: 'SELECT', options: ['A1', 'a1'] }, { partial: false }).ok, false);
  const ok = parseFieldDef({ label: 'Daraja', type: 'SELECT', options: ['A1', ' A2 ', '', 'B1'] }, { partial: false });
  assert.equal(ok.ok && ok.data.options?.join('|'), 'A1|A2|B1');
  const text = parseFieldDef({ label: 'Daraja', type: 'TEXT', options: ['x', 'y'] }, { partial: false });
  assert.deepEqual(text.ok && text.data.options, []);
  const nl = parseFieldDef({ label: 'Daraja', type: 'SELECT', options: 'A1\nA2, B1' }, { partial: false });
  assert.equal(nl.ok && nl.data.options?.join('|'), 'A1|A2|B1');
});

test("parseFieldDef: tahrirlashda turni o'zgartirib bo'lmaydi", () => {
  const r = parseFieldDef({ type: 'NUMBER' }, { partial: true, existingType: 'TEXT' });
  assert.equal(r.ok, false);
  const same = parseFieldDef({ type: 'TEXT', label: 'Yangi nom' }, { partial: true, existingType: 'TEXT' });
  assert.equal(same.ok && same.data.label, 'Yangi nom');
  const only = parseFieldDef({ required: true }, { partial: true, existingType: 'NUMBER' });
  assert.deepEqual(only.ok && only.data, { required: true });
  assert.equal(parseFieldDef({ sortOrder: -1 }, { partial: true, existingType: 'TEXT' }).ok, false);
  assert.equal(parseFieldDef({ sortOrder: 5 }, { partial: true, existingType: 'TEXT' }).ok, true);
});

test('validateCustomValues: har bir tur to\'g\'ri tekshiriladi', () => {
  const r = validateCustomValues(
    DEFS,
    { maktab: '  12-maktab ', ball: '85,5', tugilgan: '2015-05-01', daraja: 'A2', majburiy: 'bor' },
    null,
    'create'
  );
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.deepEqual(r.data, { maktab: '12-maktab', ball: 85.5, tugilgan: '2015-05-01', daraja: 'A2', majburiy: 'bor' });
  }
});

test("validateCustomValues: noto'g'ri qiymatlar", () => {
  const base = { majburiy: 'bor' };
  for (const bad of [
    { ball: 'abc' },
    { ball: 1e15 },
    { tugilgan: '2015-13-01' },
    { tugilgan: '2015-02-30' }, // kalendarda yo'q sana
    { tugilgan: '2015-06-31' },
    { daraja: 'C2' },
    { maktab: 'x'.repeat(201) },
    { maktab: 'a\u0000b' },
    { maktab: { a: 1 } },
  ]) {
    assert.equal(validateCustomValues(DEFS, { ...base, ...bad }, null, 'create').ok, false, JSON.stringify(bad));
  }
});

test("validateCustomValues: ta'rifi yo'q kalit xato, faolsiz maydon e'tiborsiz", () => {
  assert.equal(validateCustomValues(DEFS, { yoq: 'x' }, null, 'update').ok, false);
  const r = validateCustomValues(DEFS, { eski: 'qiymat', maktab: 'A' }, null, 'update');
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.data, { maktab: 'A' });
});

test("validateCustomValues: yaratishda majburiy maydon bo'lishi kerak", () => {
  assert.equal(validateCustomValues(DEFS, {}, null, 'create').ok, false);
  assert.equal(validateCustomValues(DEFS, undefined, null, 'create').ok, false);
  assert.equal(validateCustomValues(DEFS, { majburiy: '   ' }, null, 'create').ok, false);
  assert.equal(validateCustomValues(DEFS, { majburiy: 'x' }, null, 'create').ok, true);
});

test("validateCustomValues: yangilashda eski qiymatlar saqlanadi, majburiy bo'lmagan maydon bo'shatiladi", () => {
  const current = { maktab: 'A', ball: 70, majburiy: 'bor', eski: 'saqlanadi' };
  const r = validateCustomValues(DEFS, { maktab: '', ball: '71' }, current, 'update');
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.data, { ball: 71, majburiy: 'bor', eski: 'saqlanadi' });
});

test("validateCustomValues: majburiy maydonni bo'shatib bo'lmaydi, lekin yuborilmasa tegilmaydi", () => {
  assert.equal(validateCustomValues(DEFS, { majburiy: '' }, { majburiy: 'bor' }, 'update').ok, false);
  // eski o'quvchida majburiy maydon bo'sh bo'lsa ham boshqa maydonni tahrirlash mumkin
  assert.equal(validateCustomValues(DEFS, { maktab: 'Yangi' }, {}, 'update').ok, true);
});

test("validateCustomValues: noto'g'ri format", () => {
  assert.equal(validateCustomValues(DEFS, 'x', null, 'update').ok, false);
  assert.equal(validateCustomValues(DEFS, ['a'], null, 'update').ok, false);
  assert.equal(validateCustomValues(DEFS, null, { maktab: 'A' }, 'update').ok, true);
});

test("sanitizeStored: faqat matn va chekli son qoladi", () => {
  assert.deepEqual(sanitizeStored({ a: 'x', b: 2, c: null, d: [1], e: NaN, f: { z: 1 } }), { a: 'x', b: 2 });
  assert.deepEqual(sanitizeStored(null), {});
  assert.deepEqual(sanitizeStored([1, 2]), {});
  assert.deepEqual(sanitizeStored('str'), {});
});

test('displayCustomValue: sana DD.MM.YYYY, qolganlari matn', () => {
  assert.equal(displayCustomValue({ type: 'DATE' }, '2015-05-01'), '01.05.2015');
  assert.equal(displayCustomValue({ type: 'NUMBER' }, 85.5), '85.5');
  assert.equal(displayCustomValue({ type: 'TEXT' }, undefined), '');
  assert.equal(displayCustomValue({ type: 'DATE' }, 'noto\'g\'ri'), "noto'g'ri");
});
