import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REDACTED, clipSummary, diffFields, isSecretKey, sanitizeValue } from './audit-core.ts';

test('diffFields: faqat o\'zgargan maydonlar', () => {
  const before = { name: 'A guruh', price: 500000, teacherId: 't1', updatedAt: new Date(1) };
  const after = { name: 'A guruh', price: 600000, updatedAt: new Date(2) };
  const d = diffFields(before, after);
  assert.equal(d.changed, true);
  assert.deepEqual(d.before, { price: 500000 });
  assert.deepEqual(d.after, { price: 600000 });
});

test('diffFields: o\'zgarish bo\'lmasa changed=false', () => {
  const d = diffFields({ a: 1, b: new Date('2026-01-01') }, { a: 1, b: new Date('2026-01-01') });
  assert.equal(d.changed, false);
  assert.equal(d.before, null);
  assert.equal(d.after, null);
});

test('diffFields: ignore ro\'yxati', () => {
  const d = diffFields({ a: 1, note: 'x' }, { a: 1, note: 'y' }, { ignore: ['note'] });
  assert.equal(d.changed, false);
});

test('diffFields: yaratish va o\'chirish — bo\'sh bo\'lmagan maydonlar nusxasi', () => {
  const c = diffFields(null, { amount: 100, note: null, paidAt: new Date('2026-02-03T04:05:06Z') });
  assert.deepEqual(c.before, null);
  assert.deepEqual(c.after, { amount: 100, paidAt: '2026-02-03T04:05:06.000Z' });
  const del = diffFields({ name: 'X', archived: false }, null);
  assert.deepEqual(del.before, { name: 'X', archived: false });
  assert.equal(del.after, null);
});

test('maxfiy maydonlar hech qachon yozilmaydi', () => {
  const secret = 'S3cr3t-value-123';
  const d = diffFields(
    { fullName: 'Ali', passwordHash: 'old-hash', botToken: null },
    { fullName: 'Ali', passwordHash: 'new-hash', botToken: secret }
  );
  assert.deepEqual(d.before, { passwordHash: REDACTED, botToken: null });
  assert.deepEqual(d.after, { passwordHash: REDACTED, botToken: REDACTED });

  const created = diffFields(null, {
    login: 'ali',
    password: secret,
    eskizPasswordSealed: secret,
    nested: { apiKey: secret, deeper: { accessToken: secret, ok: 1 } },
    list: [{ client_secret: secret }],
  });
  const json = JSON.stringify(created);
  assert.ok(!json.includes(secret), json);
  assert.equal((created.after as Record<string, unknown>).password, REDACTED);
  assert.deepEqual((created.after as Record<string, unknown>).nested, {
    apiKey: REDACTED,
    deeper: { accessToken: REDACTED, ok: 1 },
  });
});

test('isSecretKey: so\'z bo\'yicha, oddiy maydonlarni ushlamaydi', () => {
  for (const k of ['password', 'passwordHash', 'botToken', 'webhookSecret', 'eskizPasswordSealed', 'api_key', 'APIKey', 'otp', 'cookie', 'Authorization', 'pinCode', 'passport'])
    assert.ok(isSecretKey(k), k);
  for (const k of ['notPaid', 'hashtags', 'fullName', 'amount', 'phone', 'compass', 'description'])
    assert.ok(!isSecretKey(k), k);
});

test('sanitizeValue: uzun matn va massiv qisqartiriladi', () => {
  const long = 'x'.repeat(800);
  assert.equal((sanitizeValue(long) as string).length, 501);
  const arr = sanitizeValue(Array.from({ length: 60 }, (_, i) => i)) as unknown[];
  assert.equal(arr.length, 51);
  assert.equal(sanitizeValue(undefined), null);
});

test('clipSummary', () => {
  assert.equal(clipSummary('  a   b  '), 'a b');
  assert.equal(clipSummary('x'.repeat(400)).length, 300);
});
