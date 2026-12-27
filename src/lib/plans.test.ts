import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  effectivePlan,
  exceedsLimit,
  extendPlan,
  getPlan,
  hasFeature,
  invoiceAmount,
  isPlatformAdminContact,
  planPrice,
  plansEnabled,
  trialDays,
} from './plans.ts';

const now = new Date('2026-12-15T12:00:00Z');
const day = 24 * 60 * 60 * 1000;

test('effectivePlan: tariflardan oldingi markaz (plan null) Premium', () => {
  const p = effectivePlan({ plan: null, planExpiresAt: null, trialEndsAt: null }, now);
  assert.deepEqual([p.key, p.source], ['PREMIUM', 'LEGACY']);
});

test('effectivePlan: sinov muddati ichida Premium, tugagach Bepul', () => {
  const inTrial = effectivePlan({ plan: 'FREE', planExpiresAt: null, trialEndsAt: new Date(now.getTime() + day) }, now);
  assert.deepEqual([inTrial.key, inTrial.source], ['PREMIUM', 'TRIAL']);
  const after = effectivePlan({ plan: 'FREE', planExpiresAt: null, trialEndsAt: new Date(now.getTime() - 1) }, now);
  assert.deepEqual([after.key, after.source], ['FREE', 'FREE']);
});

test('effectivePlan: to‘langan Standart, muddati o‘tsa Bepul', () => {
  const paid = effectivePlan({ plan: 'STANDARD', planExpiresAt: new Date(now.getTime() + day), trialEndsAt: null }, now);
  assert.deepEqual([paid.key, paid.source], ['STANDARD', 'PAID']);
  const expired = effectivePlan({ plan: 'STANDARD', planExpiresAt: new Date(now.getTime() - day), trialEndsAt: null }, now);
  assert.equal(expired.key, 'FREE');
});

test('effectivePlan: sinov va Standart birga bo‘lsa, sinov (Premium) ustun', () => {
  const p = effectivePlan(
    { plan: 'STANDARD', planExpiresAt: new Date(now.getTime() + 30 * day), trialEndsAt: new Date(now.getTime() + day) },
    now
  );
  assert.equal(p.key, 'PREMIUM');
});

test('cheklovlar va imkoniyatlar', () => {
  assert.equal(exceedsLimit('FREE', 'students', 30, 1, {}), true);
  assert.equal(exceedsLimit('FREE', 'students', 29, 1, {}), false);
  assert.equal(exceedsLimit('PREMIUM', 'students', 100000, 50, {}), false);
  assert.equal(hasFeature('FREE', 'aiAgent', {}), false);
  assert.equal(hasFeature('STANDARD', 'aiAgent', {}), true);
  assert.equal(hasFeature('STANDARD', 'aiAllChats', {}), false);
  assert.equal(hasFeature('PREMIUM', 'aiAllChats', {}), true);
});

test('narx env orqali o‘zgaradi, noto‘g‘ri qiymat e’tiborsiz', () => {
  assert.equal(planPrice('STANDARD', {}), 149_000);
  assert.equal(planPrice('STANDARD', { PLAN_PRICE_STANDARD: '199 000' }), 199_000);
  assert.equal(planPrice('PREMIUM', { PLAN_PRICE_PREMIUM: 'abc' }), 349_000);
  assert.equal(planPrice('FREE', { PLAN_PRICE_FREE: '5000' }), 0);
  assert.equal(getPlan('PREMIUM', { PLAN_PRICE_PREMIUM: '500000' }).price, 500_000);
  assert.equal(trialDays({}), 14);
  assert.equal(trialDays({ TRIAL_DAYS: '0' }), 0);
  assert.equal(trialDays({ TRIAL_DAYS: '1000' }), 90);
});

test('invoiceAmount: chegirmalar va yaxlitlash', () => {
  assert.equal(invoiceAmount('STANDARD', 1, {}), 149_000);
  assert.equal(invoiceAmount('STANDARD', 3, {}), 447_000);
  assert.equal(invoiceAmount('STANDARD', 6, {}), 849_000); // 894000 * 0.95 = 849300
  assert.equal(invoiceAmount('PREMIUM', 12, {}), 3_769_000); // 4188000 * 0.9 = 3769200
});

test('extendPlan: amaldagi muddatdan uzaytiradi, oy oxirini to‘g‘ri hisoblaydi', () => {
  const fromNow = extendPlan({ plan: 'FREE', planExpiresAt: null, trialEndsAt: null }, 'STANDARD', 1, now);
  assert.equal(fromNow.toISOString(), '2027-01-15T12:00:00.000Z');
  const cont = extendPlan(
    { plan: 'STANDARD', planExpiresAt: new Date('2027-01-31T00:00:00Z'), trialEndsAt: null },
    'STANDARD',
    1,
    now
  );
  assert.equal(cont.toISOString(), '2027-02-28T00:00:00.000Z');
  // Boshqa tarifga o'tsa, hozirdan hisoblanadi
  const switched = extendPlan(
    { plan: 'STANDARD', planExpiresAt: new Date('2027-03-01T00:00:00Z'), trialEndsAt: null },
    'PREMIUM',
    3,
    now
  );
  assert.equal(switched.toISOString(), '2027-03-15T12:00:00.000Z');
});

test("isPlatformAdminContact: chet el raqami oxirgi 9 xonasi bir xil bo'lsa ham admin emas", () => {
  const env = { PLATFORM_ADMINS: '990000001' };
  assert.equal(isPlatformAdminContact({ phone: '+998990000001', email: null }, env), true);
  assert.equal(isPlatformAdminContact({ phone: '+1990000001', email: null }, env), false);
  assert.equal(isPlatformAdminContact({ phone: '+7998990000001', email: null }, env), false);
});

test('isPlatformAdminContact: telefon yoki email', () => {
  const env = { PLATFORM_ADMINS: '+998 99 000 00 01, Owner@Example.com' };
  assert.equal(isPlatformAdminContact({ phone: '+998990000001', email: null }, env), true);
  assert.equal(isPlatformAdminContact({ phone: null, email: 'owner@example.com' }, env), true);
  assert.equal(isPlatformAdminContact({ phone: '+998990000002', email: 'x@y.z' }, env), false);
  assert.equal(isPlatformAdminContact({ phone: '+998990000001', email: null }, {}), false);
});

test('plansEnabled: sukut bo\'yicha yoqiq, PLANS_ENABLED=0 o\'chiradi', () => {
  assert.equal(plansEnabled({}), true);
  assert.equal(plansEnabled({ PLANS_ENABLED: '' }), true);
  assert.equal(plansEnabled({ PLANS_ENABLED: '1' }), true);
  assert.equal(plansEnabled({ PLANS_ENABLED: '0' }), false);
});
