import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DUPLICATE_WINDOW_MINUTES,
  MAX_SPLIT_LINES,
  affectsTuitionBalance,
  checkRefund,
  checkVoid,
  cleanReason,
  countsAsIncome,
  discountReasonFor,
  duplicateWarningText,
  normalizeIdempotencyKey,
  normalizeLines,
  refundRemaining,
  splitDiscount,
  type PaymentLine,
} from './payment-rules.ts';

// ---------------------------------------------------------------------------
// normalizeLines
// ---------------------------------------------------------------------------

test("normalizeLines: eski bitta to'lov shakli bitta qator bo'ladi (orqaga moslik)", () => {
  const r = normalizeLines({ amount: '500000', method: 'CARD' });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.total, 500000);
  assert.deepEqual(r.lines, [
    { amount: 500000, method: 'CARD', methodLabel: null, purpose: 'TUITION', groupId: null },
  ]);
});

test("normalizeLines: usul ko'rsatilmasa naqd, maqsad ko'rsatilmasa o'qish to'lovi", () => {
  const r = normalizeLines({ amount: 1000 });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.lines[0].method, 'CASH');
  assert.equal(r.lines[0].purpose, 'TUITION');
});

test("normalizeLines: noto'g'ri usul jimgina naqdga aylanmaydi", () => {
  const r = normalizeLines({ amount: 1000, method: 'BITCOIN' });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /usuli noto'g'ri/);
});

test("normalizeLines: bo'lingan to'lov — qatorlar va jami", () => {
  const r = normalizeLines({
    lines: [
      { amount: 300000, method: 'CASH' },
      { amount: '200 000'.replace(' ', ''), method: 'UZUM' },
      { amount: 50000, method: 'OTHER', methodLabel: '  Humo ', purpose: 'BOOKS', groupId: ' g1 ' },
    ],
  });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.total, 550000);
  assert.equal(r.lines.length, 3);
  assert.equal(r.lines[1].method, 'UZUM');
  assert.deepEqual(r.lines[2], {
    amount: 50000,
    method: 'OTHER',
    methodLabel: 'Humo',
    purpose: 'BOOKS',
    groupId: 'g1',
  });
});

test("normalizeLines: xato qatorning raqami ko'rsatiladi", () => {
  const r = normalizeLines({ lines: [{ amount: 1000 }, { amount: 0 }] });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /^2-qator: summani/);
});

test("normalizeLines: 'Boshqa' usul uchun nom majburiy, boshqa usulda nom saqlanmaydi", () => {
  const noLabel = normalizeLines({ amount: 1000, method: 'OTHER' });
  assert.equal(noLabel.ok, false);
  const stray = normalizeLines({ amount: 1000, method: 'CASH', methodLabel: 'Humo' });
  assert.ok(stray.ok);
  if (stray.ok) assert.equal(stray.lines[0].methodLabel, null);
});

test("normalizeLines: bo'sh, juda ko'p va noto'g'ri turdagi qatorlar rad etiladi", () => {
  assert.equal(normalizeLines({ lines: [] }).ok, false);
  assert.equal(normalizeLines({ lines: 'x' }).ok, false);
  assert.equal(normalizeLines({ lines: [null] }).ok, false);
  assert.equal(normalizeLines({ lines: [[1]] }).ok, false);
  const many = Array.from({ length: MAX_SPLIT_LINES + 1 }, () => ({ amount: 1000 }));
  assert.equal(normalizeLines({ lines: many }).ok, false);
  const max = Array.from({ length: MAX_SPLIT_LINES }, () => ({ amount: 1000 }));
  assert.equal(normalizeLines({ lines: max }).ok, true);
});

test("normalizeLines: summa — faqat son yoki matn; musbat va chegaradan oshmaydi", () => {
  assert.equal(normalizeLines({ amount: true }).ok, false);
  assert.equal(normalizeLines({ amount: null }).ok, false);
  assert.equal(normalizeLines({ amount: '' }).ok, false);
  assert.equal(normalizeLines({ amount: -5 }).ok, false);
  assert.equal(normalizeLines({ amount: 'abc' }).ok, false);
  assert.equal(normalizeLines({ amount: 2_000_000_001 }).ok, false);
  assert.equal(normalizeLines({ amount: 2_000_000_000 }).ok, true);
});

test("normalizeLines: jami summa Postgres INT chegarasidan oshmaydi", () => {
  const r = normalizeLines({ lines: [{ amount: 1_500_000_000 }, { amount: 1_500_000_000 }] });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /Jami summa/);
});

test("normalizeLines: guruh va maqsad tekshiriladi", () => {
  assert.equal(normalizeLines({ amount: 1000, purpose: 'GIFT' }).ok, false);
  assert.equal(normalizeLines({ amount: 1000, groupId: 12 }).ok, false);
  const blank = normalizeLines({ amount: 1000, groupId: '   ' });
  assert.ok(blank.ok);
  if (blank.ok) assert.equal(blank.lines[0].groupId, null);
});

// ---------------------------------------------------------------------------
// Chegirma
// ---------------------------------------------------------------------------

const L = (purpose: PaymentLine['purpose'], amount = 1000): PaymentLine => ({
  amount,
  method: 'CASH',
  methodLabel: null,
  purpose,
  groupId: null,
});

test("splitDiscount: chegirma birinchi o'qish to'lovi qatoriga yoziladi", () => {
  const r = splitDiscount([L('BOOKS'), L('TUITION'), L('TUITION')], 50000);
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual(r.discounts, [0, 50000, 0]);
});

test("splitDiscount: chegirma 0 bo'lsa hamma qator 0; o'qish qatori bo'lmasa xato", () => {
  const none = splitDiscount([L('BOOKS')], 0);
  assert.ok(none.ok);
  if (none.ok) assert.deepEqual(none.discounts, [0]);
  const bad = splitDiscount([L('BOOKS'), L('EXAM')], 1000);
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.match(bad.error, /o'qish to'lovi/);
});

test("discountReasonFor: chegirma bo'lsa sabab majburiy", () => {
  assert.deepEqual(discountReasonFor(0, ''), { ok: true, reason: null });
  assert.deepEqual(discountReasonFor(0, 'keraksiz'), { ok: true, reason: null });
  assert.equal(discountReasonFor(1000, '').ok, false);
  assert.equal(discountReasonFor(1000, 'ab').ok, false);
  assert.deepEqual(discountReasonFor(1000, '  Aka-uka   chegirmasi '), { ok: true, reason: 'Aka-uka chegirmasi' });
});

// ---------------------------------------------------------------------------
// Qaytarish va bekor qilish
// ---------------------------------------------------------------------------

test('refundRemaining: naqd summa − qaytarilgan, manfiy bo\'lmaydi', () => {
  assert.equal(refundRemaining({ amount: 500000, refundedAmount: 0 }), 500000);
  assert.equal(refundRemaining({ amount: 500000, refundedAmount: 200000 }), 300000);
  assert.equal(refundRemaining({ amount: 500000, refundedAmount: 600000 }), 0);
});

test("checkRefund: bo'sh summa = qolgan qismi to'liq; qisman va chegaralar", () => {
  const full = checkRefund({ amount: 500000, refundedAmount: 100000 }, null);
  assert.ok(full.ok);
  if (full.ok) {
    assert.equal(full.amount, 400000);
    assert.equal(full.remaining, 400000);
  }
  const part = checkRefund({ amount: 500000, refundedAmount: 0 }, 150000);
  assert.ok(part.ok);
  if (part.ok) assert.equal(part.amount, 150000);
  assert.equal(checkRefund({ amount: 500000, refundedAmount: 0 }, 500000).ok, true);
});

test("checkRefund: noto'g'ri summalar va holatlar", () => {
  const p = { amount: 500000, refundedAmount: 100000 };
  for (const bad of [0, -1, 400001, 1.5, Number.NaN]) {
    const r = checkRefund(p, bad);
    assert.equal(r.ok, false, String(bad));
    if (!r.ok) assert.match(r.error, /1 dan 400 000 gacha/);
  }
  const done = checkRefund({ amount: 500000, refundedAmount: 500000 }, null);
  assert.equal(done.ok, false);
  if (!done.ok) assert.equal(done.status, 409);
  const voided = checkRefund({ amount: 500000, refundedAmount: 0, voidedAt: new Date() }, 1000);
  assert.equal(voided.ok, false);
  if (!voided.ok) {
    assert.equal(voided.status, 409);
    assert.match(voided.error, /Bekor qilingan/);
  }
});

test("cleanReason: kamida 3 belgi, bo'shliqlar yig'iladi", () => {
  assert.equal(cleanReason(''), null);
  assert.equal(cleanReason('ab'), null);
  assert.equal(cleanReason(null), null);
  assert.equal(cleanReason('  Xato   kiritilgan '), 'Xato kiritilgan');
  assert.equal(cleanReason('x'.repeat(500))?.length, 300);
});

test("checkVoid: qaytarishi bor yoki allaqachon bekor qilingan to'lov bekor qilinmaydi", () => {
  assert.equal(checkVoid([], 'xato').ok, false);
  const ok = checkVoid([{ refundedAmount: 0 }, { refundedAmount: 0 }], ' Xato kiritilgan ');
  assert.ok(ok.ok);
  if (ok.ok) assert.equal(ok.reason, 'Xato kiritilgan');

  const refunded = checkVoid([{ refundedAmount: 0 }, { refundedAmount: 1000 }], 'xato kiritildi');
  assert.equal(refunded.ok, false);
  if (!refunded.ok) assert.equal(refunded.status, 409);

  const already = checkVoid([{ refundedAmount: 0, voidedAt: new Date() }], 'xato kiritildi');
  assert.equal(already.ok, false);
  if (!already.ok) assert.equal(already.status, 409);

  const noReason = checkVoid([{ refundedAmount: 0 }], ' a ');
  assert.equal(noReason.ok, false);
  if (!noReason.ok) assert.equal(noReason.status, undefined);
});

// ---------------------------------------------------------------------------
// Holat belgilari
// ---------------------------------------------------------------------------

test("countsAsIncome va affectsTuitionBalance: bekor qilingan hech narsaga kirmaydi, maqsad hisobga olinadi", () => {
  assert.equal(countsAsIncome({}), true);
  assert.equal(countsAsIncome({ voidedAt: new Date() }), false);
  assert.equal(affectsTuitionBalance({}), true); // eski yozuv: maqsadi yo'q → o'qish
  assert.equal(affectsTuitionBalance({ purpose: 'TUITION' }), true);
  assert.equal(affectsTuitionBalance({ purpose: 'BOOKS' }), false);
  assert.equal(affectsTuitionBalance({ purpose: 'TUITION', voidedAt: new Date() }), false);
  // Kitob to'lovi kirim hisoblanadi, lekin o'qish qarzini yopmaydi
  assert.equal(countsAsIncome({ purpose: 'BOOKS' }), true);
});

// ---------------------------------------------------------------------------
// Takror yuborishdan himoya
// ---------------------------------------------------------------------------

test("normalizeIdempotencyKey: UUID va xavfsiz kalitlar; qisqa/g'alati qiymatlar rad etiladi", () => {
  assert.equal(
    normalizeIdempotencyKey('3f2b8c1e-9d4a-4c6b-8e1f-0a1b2c3d4e5f'),
    '3f2b8c1e-9d4a-4c6b-8e1f-0a1b2c3d4e5f'
  );
  assert.equal(normalizeIdempotencyKey('short'), null);
  assert.equal(normalizeIdempotencyKey('x'.repeat(65)), null);
  assert.equal(normalizeIdempotencyKey('has space in it!'), null);
  assert.equal(normalizeIdempotencyKey("'; DROP TABLE payments;--"), null);
  assert.equal(normalizeIdempotencyKey(12345678), null);
  assert.equal(normalizeIdempotencyKey(null), null);
});

test('duplicateWarningText: oyna va matn', () => {
  assert.equal(DUPLICATE_WINDOW_MINUTES, 10);
  assert.match(duplicateWarningText(500000, 0.2), /500 000 so'm\) hozirgina/);
  assert.match(duplicateWarningText(500000, 3.4), /3 daqiqa oldin/);
});
