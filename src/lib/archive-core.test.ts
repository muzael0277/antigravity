import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARCHIVE_TYPES, DEFAULT_REASONS, formatBytes, isArchiveType, isSnapshotType, pickSnapshot, reviveSnapshot, validateReasonName } from './archive-core.ts';

test('arxiv turlari', () => {
  assert.equal(ARCHIVE_TYPES.length, 9);
  assert.ok(isArchiveType('STUDENT') && !isArchiveType('PAYMENT') && !isArchiveType(1));
  assert.ok(isSnapshotType('COURSE') && !isSnapshotType('STUDENT'));
});

test('nusxa: oq ro\'yxat, sana ISO, markaz id yo\'q', () => {
  const snap = pickSnapshot('COURSE', { id: 'c1', centerId: 'X', name: 'Ingliz', monthlyFee: 300000, createdAt: new Date('2026-01-02T03:04:05Z'), secret: 'x', billingCycle: null });
  assert.equal(snap.centerId, undefined);
  assert.equal(snap.secret, undefined);
  assert.equal(snap.createdAt, '2026-01-02T03:04:05.000Z');
  assert.equal(snap.billingCycle, null);
  const back = reviveSnapshot('COURSE', JSON.parse(JSON.stringify(snap)));
  assert.ok(back && back.createdAt instanceof Date && back.id === 'c1' && back.monthlyFee === 300000);
});

test('nusxa buzuq bo\'lsa tiklanmaydi; begona maydon o\'tmaydi', () => {
  assert.equal(reviveSnapshot('BRANCH', null), null);
  assert.equal(reviveSnapshot('BRANCH', []), null);
  assert.equal(reviveSnapshot('BRANCH', { name: 'A' }), null);
  const ok = reviveSnapshot('BRANCH', { id: 'b', name: 'A', centerId: 'HACK', isMain: true });
  assert.ok(ok && ok.centerId === undefined && ok.isMain === undefined);
});

test('sabab nomi tekshiruvi', () => {
  assert.deepEqual(validateReasonName('  Narx   qimmat '), { ok: true, name: 'Narx qimmat' });
  assert.equal(validateReasonName('a').ok, false);
  assert.equal(validateReasonName('x'.repeat(81)).ok, false);
  assert.equal(validateReasonName(5).ok, false);
  assert.ok(DEFAULT_REASONS.DEPARTURE.length >= 5 && DEFAULT_REASONS.GROUP_REMOVAL.length >= 4);
});

test('hajm formati', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB');
});
