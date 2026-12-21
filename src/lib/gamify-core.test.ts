import test from 'node:test';
import assert from 'node:assert/strict';
import {
  availableForBranch, badgesToAward, coinsFromPoints, maskName, normalizeGamification, parseBadgeInput, parseItemInput,
  parsePointsInput, periodStartYmd, pointsCost, rankRows, REDEMPTION_FLOW, validateGamificationInput,
} from './gamify-core.ts';

test('kurs: normalizatsiya, validatsiya, hisob', () => {
  assert.equal(normalizeGamification(null).pointsPerCoin, 10);
  assert.equal(normalizeGamification({ pointsPerCoin: 25 }).pointsPerCoin, 25);
  assert.equal(normalizeGamification({ pointsPerCoin: 0 }).pointsPerCoin, 10);
  assert.equal(normalizeGamification({ pointsPerCoin: 2.5 }).pointsPerCoin, 10);
  assert.equal(validateGamificationInput({ pointsPerCoin: 0 }).ok, false);
  assert.equal(validateGamificationInput({ pointsPerCoin: 'x' }).ok, false);
  assert.ok(validateGamificationInput({ pointsPerCoin: 5 }).ok);
  assert.equal(pointsCost(3, 10), 30);
  assert.equal(coinsFromPoints(37, 10), 3);
  assert.equal(coinsFromPoints(-5, 10), 0);
  assert.equal(coinsFromPoints(5, 0), 0);
});

test('parsePointsInput', () => {
  assert.deepEqual(parsePointsInput({ amount: 5 }, { allowNegative: false }), { ok: true, amount: 5, reason: 'MANUAL', note: null });
  assert.equal(parsePointsInput({ amount: 0 }, { allowNegative: true }).ok, false);
  assert.equal(parsePointsInput({ amount: 1.5 }, { allowNegative: true }).ok, false);
  assert.equal(parsePointsInput({ amount: -3 }, { allowNegative: false }).ok, false);
  const neg = parsePointsInput({ amount: -3, note: ' xato ' }, { allowNegative: true });
  assert.ok(neg.ok && neg.reason === 'ADJUST' && neg.note === 'xato');
  assert.equal(parsePointsInput({ amount: 20000 }, { allowNegative: true }).ok, false);
  const r = parsePointsInput({ amount: 2, reason: 'EXAM' }, { allowNegative: false });
  assert.ok(r.ok && r.reason === 'EXAM');
  assert.ok(parsePointsInput({ amount: 2, reason: 'CONVERSION' }, { allowNegative: false }).ok); // begona sabab MANUAL ga tushadi
});

test('rankRows: raqobat reytingi va maskName', () => {
  const r = rankRows([{ id: 'a', points: 5 }, { id: 'b', points: 9 }, { id: 'c', points: 9 }, { id: 'd', points: 1 }]);
  assert.deepEqual(r.map((x) => [x.id, x.rank]), [['b', 1], ['c', 1], ['a', 3], ['d', 4]]);
  assert.equal(maskName('Ali Valiyev Karimovich'), 'Ali V.');
  assert.equal(maskName('  Madina '), 'Madina');
  assert.equal(maskName(''), '—');
});

test('periodStartYmd', () => {
  assert.equal(periodStartYmd('all', '2026-12-21'), null);
  assert.equal(periodStartYmd('month', '2026-12-21'), '2026-12-01');
  assert.equal(periodStartYmd('week', '2026-12-21'), '2026-12-21'); // dushanba
  assert.equal(periodStartYmd('week', '2026-12-27'), '2026-12-21'); // yakshanba
  assert.equal(periodStartYmd('week', '2026-12-23'), '2026-12-21');
});

test('badgesToAward', () => {
  const defs = [
    { id: 'm', metric: 'MANUAL', threshold: 0, isActive: true },
    { id: 'p50', metric: 'POINTS_EARNED', threshold: 50, isActive: true },
    { id: 'p100', metric: 'POINTS_EARNED', threshold: 100, isActive: true },
    { id: 'off', metric: 'POINTS_EARNED', threshold: 10, isActive: false },
  ];
  assert.deepEqual(badgesToAward(defs, 60, []), ['p50']);
  assert.deepEqual(badgesToAward(defs, 120, ['p50']), ['p100']);
  assert.deepEqual(badgesToAward(defs, 10, []), []);
  assert.equal(parseBadgeInput({ name: '' }).ok, false);
  assert.equal(parseBadgeInput({ name: 'X', metric: 'POINTS_EARNED', threshold: 0 }).ok, false);
  const b = parseBadgeInput({ name: 'Faol', metric: 'POINTS_EARNED', threshold: '100', icon: '⭐' });
  assert.ok(b.ok && b.value.threshold === 100 && b.value.icon === '⭐');
});

test('parseItemInput va filial', () => {
  assert.equal(parseItemInput({ name: '', coinPrice: 5, stock: 1 }).ok, false);
  assert.equal(parseItemInput({ name: 'Daftar', coinPrice: 0, stock: 1 }).ok, false);
  assert.equal(parseItemInput({ name: 'Daftar', coinPrice: 5, stock: -1 }).ok, false);
  assert.equal(parseItemInput({ name: 'Daftar', coinPrice: 5.5, stock: 1 }).ok, false);
  const ok = parseItemInput({ name: 'Daftar', coinPrice: 5, stock: 3, branchIds: ['b1', 'b1', ''] });
  assert.ok(ok.ok && ok.value.branchIds?.length === 1);
  const p = parseItemInput({ stock: 0 }, { partial: true });
  assert.ok(p.ok && p.value.stock === 0 && p.value.name === undefined);
  assert.equal(availableForBranch([], null), true);
  assert.equal(availableForBranch(['b1'], 'b1'), true);
  assert.equal(availableForBranch(['b1'], 'b2'), false);
  assert.equal(availableForBranch(['b1'], null), false);
});

test('REDEMPTION_FLOW', () => {
  assert.deepEqual(REDEMPTION_FLOW.approve.from, ['PENDING']);
  assert.ok(!REDEMPTION_FLOW.deliver.from.includes('PENDING'));
  assert.ok(REDEMPTION_FLOW.reject.refund && REDEMPTION_FLOW.cancel.refund);
  assert.ok(!REDEMPTION_FLOW.deliver.refund);
});
