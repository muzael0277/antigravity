import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  centerIsOpen,
  centerStatus,
  daysSince,
  deleteDateFrom,
  isInactive,
  latestDate,
  purgeConfirmed,
  shouldTouchSeen,
} from './platform-core.ts';

const now = new Date('2026-12-15T12:00:00Z');
const days = (n: number) => new Date(now.getTime() - n * 86400000);

test('center status', () => {
  assert.equal(centerStatus({ blockedAt: null, deleteAfter: null }, now), 'ACTIVE');
  assert.equal(centerStatus({ blockedAt: days(1), deleteAfter: null }, now), 'BLOCKED');
  assert.equal(centerStatus({ blockedAt: days(1), deleteAfter: days(-5) }, now), 'DELETE_PENDING');
  assert.equal(centerStatus({ blockedAt: days(40), deleteAfter: days(1) }, now), 'DELETE_READY');
  assert.equal(centerIsOpen({ blockedAt: null, deleteAfter: null }), true);
  assert.equal(centerIsOpen({ blockedAt: days(1), deleteAfter: null }), false);
});

test('delete date is 30 days later', () => {
  assert.equal(deleteDateFrom(now).toISOString(), '2027-01-14T12:00:00.000Z');
});

test('inactivity', () => {
  assert.equal(daysSince(null, now), null);
  assert.equal(daysSince(days(3), now), 3);
  assert.equal(isInactive(days(31), days(100), now), true);
  assert.equal(isInactive(days(2), days(100), now), false);
  assert.equal(isInactive(null, days(40), now), true);
  assert.equal(isInactive(null, days(5), now), false);
  assert.equal(latestDate(null, days(5), days(2), undefined)?.toISOString(), days(2).toISOString());
  assert.equal(latestDate(null), null);
});

test('seen throttle', () => {
  assert.equal(shouldTouchSeen(null, now), true);
  assert.equal(shouldTouchSeen(new Date(now.getTime() - 5 * 60000), now), false);
  assert.equal(shouldTouchSeen(new Date(now.getTime() - 11 * 60000), now), true);
});

test('purge needs exact slug', () => {
  assert.equal(purgeConfirmed('academy-xpro', ' Academy-Xpro '), true);
  assert.equal(purgeConfirmed('academy-xpro', 'academy'), false);
  assert.equal(purgeConfirmed('academy-xpro', undefined), false);
});
