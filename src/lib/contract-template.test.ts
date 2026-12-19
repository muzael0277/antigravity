import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTRACT_NUMBER_TOKEN,
  CONTRACT_PLACEHOLDERS,
  DEFAULT_CONTRACT_TEMPLATE,
  formatContractNumber,
  nextContractSeq,
  renderTemplate,
  stampContractNumber,
  unknownPlaceholders,
} from './contract-template.ts';

test("standart shablondagi barcha o'rinbosarlar ro'yxatda ma'lum", () => {
  assert.deepEqual(unknownPlaceholders(DEFAULT_CONTRACT_TEMPLATE), []);
  const used = new Set([...DEFAULT_CONTRACT_TEMPLATE.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]));
  assert.ok(used.has('contractNumber'));
  assert.ok(used.has('groupsList'));
  assert.ok(used.has('studentName'));
  for (const u of used) assert.ok(CONTRACT_PLACEHOLDERS.some((p) => p.key === u), u);
});

test('renderTemplate: almashtirish va yetishmayotganlarni qaytarish', () => {
  const r = renderTemplate('Salom {{ name }}! {{name}} / {{missing}} / {{empty}}', { name: 'Ali', empty: '' });
  assert.equal(r.text, 'Salom Ali! Ali /  / ');
  assert.deepEqual(r.missing.sort(), ['empty', 'missing']);
});

test("renderTemplate: qiymat ichidagi {{...}} qayta ishlanmaydi (in'ektsiya yo'q)", () => {
  const r = renderTemplate('A: {{x}} B: {{y}}', { x: '{{y}}', y: 'qiymat' });
  assert.equal(r.text, 'A: {{y}} B: qiymat');
});

test('renderTemplate: HTML belgilariga tegmaydi (chop etishda matn sifatida chiqariladi)', () => {
  const r = renderTemplate('{{x}}', { x: '<b>"&</b>' });
  assert.equal(r.text, '<b>"&</b>');
});

test("unknownPlaceholders: imlo xatosini ushlaydi", () => {
  assert.deepEqual(unknownPlaceholders('{{studentName}} {{studentNam}} {{foo}} {{foo}}').sort(), ['foo', 'studentNam']);
});

test('formatContractNumber: 4 xonali tartib raqami', () => {
  assert.equal(formatContractNumber(2026, 1), 'SH-2026-0001');
  assert.equal(formatContractNumber(2026, 123), 'SH-2026-0123');
  assert.equal(formatContractNumber(2026, 12345), 'SH-2026-12345');
});

test("nextContractSeq: shu yildagi eng katta raqam + 1, boshqa yillar va noto'g'ri raqamlar hisobga olinmaydi", () => {
  assert.equal(nextContractSeq([], 2026), 1);
  assert.equal(nextContractSeq([null, undefined, 'xx'], 2026), 1);
  assert.equal(nextContractSeq(['SH-2026-0001', 'SH-2026-0007', 'SH-2025-0099', 'SH-2026-0003'], 2026), 8);
  assert.equal(nextContractSeq(['SH-2025-0099'], 2026), 1);
  assert.equal(nextContractSeq(['SH-2026-12345'], 2026), 12346);
});

test("stampContractNumber: faqat shartnoma raqami belgisi almashtiriladi", () => {
  const text = `№ ${CONTRACT_NUMBER_TOKEN} va yana ${CONTRACT_NUMBER_TOKEN}; {{boshqa}} qoladi`;
  assert.equal(stampContractNumber(text, 'SH-2026-0005'), '№ SH-2026-0005 va yana SH-2026-0005; {{boshqa}} qoladi');
  assert.equal(stampContractNumber('raqamsiz matn', 'SH-2026-0005'), 'raqamsiz matn');
});
