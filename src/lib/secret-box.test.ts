import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { openSecret, sealSecret } from './secret-box.ts';

const saved = { enc: process.env.ENCRYPTION_KEY, db: process.env.DATABASE_URL };

function setEnv(name: 'ENCRYPTION_KEY' | 'DATABASE_URL', value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

afterEach(() => {
  setEnv('ENCRYPTION_KEY', saved.enc);
  setEnv('DATABASE_URL', saved.db);
});

test('ENCRYPTION_KEY keyin qo\'shilsa ham eski qiymat ochiladi', () => {
  setEnv('ENCRYPTION_KEY', undefined);
  setEnv('DATABASE_URL', 'postgresql://test-a');
  const sealed = sealSecret('bot-token');

  setEnv('ENCRYPTION_KEY', 'yangi-kalit');
  assert.equal(openSecret(sealed), 'bot-token');
});

test('ENCRYPTION_KEY bilan shifrlangan qiymat baza manzili o\'zgarsa ham ochiladi', () => {
  setEnv('ENCRYPTION_KEY', 'kalit');
  setEnv('DATABASE_URL', 'postgresql://test-a');
  const sealed = sealSecret('sms-parol');

  setEnv('DATABASE_URL', 'postgresql://test-b');
  assert.equal(openSecret(sealed), 'sms-parol');
});

test('begona kalit, bo\'sh yoki buzilgan qiymat ochilmaydi', () => {
  setEnv('ENCRYPTION_KEY', 'kalit');
  setEnv('DATABASE_URL', 'postgresql://test-a');
  const sealed = sealSecret('maxfiy');

  setEnv('ENCRYPTION_KEY', 'boshqa-kalit');
  setEnv('DATABASE_URL', 'postgresql://test-b');
  assert.equal(openSecret(sealed), null);
  assert.equal(openSecret(null), null);
  assert.equal(openSecret('v2.a.b.c'), null);
  assert.equal(openSecret('v1.buzilgan'), null);
});
