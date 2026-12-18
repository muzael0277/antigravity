import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOpeningPreview,
  normalizeName,
  parseCsvRows,
  parseDebtAmount,
  parseDebtDate,
  phoneTail,
} from './opening-debt.ts';

const TODAY = '2026-12-18';
const students = [
  { id: 's1', fullName: 'Ali Valiyev', phone: '+998901234567' },
  { id: 's2', fullName: "Nodira G'aniyeva", phone: '+998911112233' },
  { id: 's3', fullName: 'Bobur Karimov', phone: null },
  { id: 's4', fullName: 'Bobur Karimov', phone: '+998935556677' },
  { id: 's5', fullName: 'Sardor Aliyev', phone: null },
];

test('parseDebtAmount: turli yozilishlar', () => {
  assert.equal(parseDebtAmount('350000'), 350000);
  assert.equal(parseDebtAmount('350 000'), 350000);
  assert.equal(parseDebtAmount('1\u00a0200\u00a0000'), 1200000);
  assert.equal(parseDebtAmount('1,200,000'), 1200000);
  assert.equal(parseDebtAmount('1.200.000'), 1200000);
  assert.equal(parseDebtAmount("350 000 so'm"), 350000);
  assert.equal(parseDebtAmount('-500000'), 500000);
  assert.equal(parseDebtAmount('1200000.40'), 1200000);
  assert.equal(parseDebtAmount('1,200,000.60'), 1200001);
  assert.equal(parseDebtAmount(250000), 250000);
  assert.equal(parseDebtAmount('0'), null);
  assert.equal(parseDebtAmount(''), null);
  assert.equal(parseDebtAmount('abc'), null);
  assert.equal(parseDebtAmount('3000000000'), null);
});

test('parseDebtDate: formatlar, bo\'sh, kelajak, noto\'g\'ri', () => {
  assert.deepEqual(parseDebtDate('', TODAY), { value: TODAY });
  assert.deepEqual(parseDebtDate('01.09.2026', TODAY), { value: '2026-09-01' });
  assert.deepEqual(parseDebtDate('1/9/2026', TODAY), { value: '2026-09-01' });
  assert.deepEqual(parseDebtDate('2026-09-01', TODAY), { value: '2026-09-01' });
  assert.ok('error' in parseDebtDate('31.02.2026', TODAY));
  assert.ok('error' in parseDebtDate('01.01.2027', TODAY));
  assert.ok('error' in parseDebtDate('kecha', TODAY));
});

test('normalizeName va phoneTail', () => {
  assert.equal(normalizeName("  Nodira   Gʻaniyeva "), "nodira g'aniyeva");
  assert.equal(phoneTail('+998 (90) 123-45-67'), '901234567');
  assert.equal(phoneTail(null), '');
});

test('parseCsvRows: ; ajratgich, qo\'shtirnoq, BOM', () => {
  const rows = parseCsvRows('\ufeffIsm-familiya;Telefon;Qarz summasi\n"Valiyev; Ali";901234567;"350 000"\n\n;;\n');
  assert.equal(rows.length, 1);
  assert.equal(rows[0]['ism-familiya'], 'Valiyev; Ali');
  assert.equal(rows[0]['qarz summasi'], '350 000');
});

test('buildOpeningPreview: telefon va ism bo\'yicha moslash, xatolar', () => {
  const rows: Record<string, string>[] = [
    { 'ism-familiya': 'Ali Valiyev', telefon: '90 123 45 67', 'qarz summasi': '350 000', 'sana (kk.oo.yyyy)': '01.09.2026', izoh: 'Sentyabr' },
    { 'ism-familiya': "Nodira Gʻaniyeva", 'qarz summasi': '200000' }, // ism bo'yicha
    { 'ism-familiya': 'Bobur Karimov', 'qarz summasi': '100000' }, // ikki bir xil ism
    { 'ism-familiya': 'Noma\'lum Odam', 'qarz summasi': '100000' },
    { telefon: '+998 99 000 00 00', 'qarz summasi': '100000' }, // telefon topilmadi
    { 'ism-familiya': 'Sardor Aliyev', 'qarz summasi': 'yuz ming' },
    { 'ism-familiya': 'Sardor Aliyev' },
    { 'ism-familiya': 'Ali Valiyev', 'qarz summasi': '50000' }, // faylda takror
    { 'ism-familiya': 'Boshqa Ism', telefon: '935556677', 'qarz summasi': '120000', sana: '15.10.2026' },
  ];
  const p = buildOpeningPreview(rows, students, { today: TODAY });
  const r = p.rows;
  assert.equal(r[0].studentId, 's1');
  assert.equal(r[0].amount, 350000);
  assert.equal(r[0].date, '2026-09-01');
  assert.equal(r[0].note, 'Sentyabr');
  assert.equal(r[0].line, 2);
  assert.equal(r[1].studentId, 's2');
  assert.equal(r[1].date, TODAY);
  assert.match(r[2].error!, /2 ta o'quvchi/);
  assert.match(r[3].error!, /topilmadi/);
  assert.match(r[4].error!, /telefon bilan/);
  assert.match(r[5].error!, /noto'g'ri/);
  assert.match(r[6].error!, /yozilmagan/);
  assert.match(r[7].error!, /2-qatorda/);
  assert.equal(r[8].studentId, 's4');
  assert.match(r[8].warning!, /Bobur Karimov/);
  assert.equal(p.validCount, 3);
  assert.equal(p.errorCount, 6);
  assert.equal(p.validTotal, 350000 + 200000 + 120000);
});

test('buildOpeningPreview: oldin kiritilgan eski qarz', () => {
  const existing = new Map([['s1', [350000]], ['s2', [90000]]]);
  const p = buildOpeningPreview(
    [
      { telefon: '901234567', 'qarz summasi': '350000' },
      { telefon: '911112233', 'qarz summasi': '200000' },
    ],
    students,
    { today: TODAY, existing }
  );
  assert.match(p.rows[0].error!, /allaqachon/);
  assert.equal(p.rows[1].error, null);
  assert.match(p.rows[1].warning!, /90\s000/);
});

test("buildOpeningPreview: ID bo'yicha moslash", () => {
  const withCodes = students.map((s, i) => ({ ...s, studentCode: `GL${4821 + i}` }));
  const p = buildOpeningPreview(
    [
      { id: 'gl 4823', 'qarz summasi': '100000' }, // s3: telefoni yo'q, ism takrorlanadi — ID hal qiladi
      { id: 'GL4821', telefon: '911112233', 'qarz summasi': '50000' }, // telefon boshqa o'quvchiniki
      { id: 'GL9999', 'ism-familiya': 'Ali Valiyev', 'qarz summasi': '1000' },
    ],
    withCodes,
    { today: TODAY }
  );
  assert.equal(p.rows[0].studentId, 's3');
  assert.equal(p.rows[0].error, null);
  assert.equal(p.rows[1].studentId, 's1');
  assert.match(p.rows[1].warning!, /telefoni boshqacha/);
  assert.match(p.rows[2].error!, /ID bilan o'quvchi topilmadi/);
  assert.equal(p.validCount, 2);
});
