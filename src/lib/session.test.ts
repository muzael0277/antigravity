import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signToken, verifyToken, signSuperadminToken, verifySuperadminToken } from './session.ts';

test('superadmin tokeni CRM sessiyasi sifatida qabul qilinmaydi', async () => {
  const sa = await signSuperadminToken({ phone: '+998990001060', name: 'A' });
  assert.equal(await verifyToken(sa), null);
  assert.deepEqual(await verifySuperadminToken(sa), { phone: '+998990001060', name: 'A' });
});

test('CRM tokeni superadmin sessiyasi sifatida qabul qilinmaydi', async () => {
  const crm = await signToken({ userId: 'u1', role: 'ADMIN', centerId: 'c1' });
  assert.equal(await verifySuperadminToken(crm), null);
  assert.equal((await verifyToken(crm))?.userId, 'u1');
});

test('buzilgan token rad etiladi', async () => {
  const sa = await signSuperadminToken({ phone: '+998990001060', name: 'A' });
  assert.equal(await verifySuperadminToken(sa.slice(0, -3) + 'abc'), null);
});
