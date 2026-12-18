import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  centerInitials,
  codeDigits,
  looksLikeStudentCode,
  normalizeCodeQuery,
  pickStudentCode,
} from './student-code-core.ts';

test('centerInitials: markaz nomidan bosh harflar', () => {
  assert.equal(centerInitials('Genius Land'), 'GL');
  assert.equal(centerInitials('Genius Land NTM'), 'GL');
  assert.equal(centerInitials("Ilm ziyo o'quv markazi"), 'IZ');
  assert.equal(centerInitials('Cambridge'), 'CA');
  assert.equal(centerInitials('Билим маркази'), 'BI');
  assert.equal(centerInitials('  '), 'LX');
  assert.equal(centerInitials('123'), 'LX');
  assert.equal(centerInitials('A'), 'AX');
});

test("normalizeCodeQuery va looksLikeStudentCode", () => {
  assert.equal(normalizeCodeQuery(' gl 48-21 '), 'GL4821');
  assert.ok(looksLikeStudentCode('gl4821'));
  assert.ok(looksLikeStudentCode('GL 48210'));
  assert.ok(!looksLikeStudentCode('Ali'));
  assert.ok(!looksLikeStudentCode('4821'));
});

test("pickStudentCode: 4 xonali, band bo'lmagan", () => {
  const used = new Set(['GL1000', 'GL5000']);
  let k = 0;
  const seq = [0, 4000 / 9000, 0.5]; // 1000 (band), 5000 (band), 5500
  const code = pickStudentCode('GL', used, () => seq[k++ % seq.length]);
  assert.equal(code, 'GL5500');
  for (let i = 0; i < 50; i++) {
    const c = pickStudentCode('GL', used);
    assert.match(c, /^GL\d{4}$/);
    assert.ok(!used.has(c));
  }
});

test("codeDigits: 4 xonalilar 90% band bo'lsa 5 xonaga o'tadi", () => {
  const used = new Set<string>();
  for (let n = 1000; n < 1000 + 8099; n++) used.add('GL' + n);
  assert.equal(codeDigits(used, 'GL'), 4);
  used.add('GL9099');
  assert.equal(codeDigits(used, 'GL'), 5);
  assert.match(pickStudentCode('GL', used), /^GL\d{5}$/);
  // boshqa prefiks hisobga olinmaydi
  assert.equal(codeDigits(used, 'AB'), 4);
});

test("pickStudentCode: tasodif omad bermasa ham bo'sh raqam topiladi", () => {
  const used = new Set(['GL1000', 'GL1001']);
  assert.equal(pickStudentCode('GL', used, () => 0), 'GL1002');
});
