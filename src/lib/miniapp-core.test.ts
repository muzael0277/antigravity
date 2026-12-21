import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  MODULE_KEYS, normalizeConfig, readableTextColor, resolveModules, safeLogoUrl, validateConfigInput, verifyInitData,
} from './miniapp-core.ts';

const TOKEN = '123456:TEST-TOKEN-abcdef';
function sign(fields: Record<string, string>, token = TOKEN): string {
  const pairs = Object.entries(fields).map(([k, v]) => `${k}=${v}`).sort();
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secret).update(pairs.join('\n')).digest('hex');
  const p = new URLSearchParams(fields);
  p.set('hash', hash);
  return p.toString();
}
const NOW = 1_800_000_000;
const user = JSON.stringify({ id: 777001, first_name: 'Ali', last_name: 'Valiyev', username: 'ali' });

test('verifyInitData: to\'g\'ri imzo', () => {
  const r = verifyInitData(sign({ auth_date: String(NOW - 10), user, query_id: 'AAH' }), TOKEN, NOW);
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.user.id, '777001');
    assert.equal(r.user.firstName, 'Ali');
  }
});

test('verifyInitData: noto\'g\'ri token, o\'zgartirilgan maydon, hash yo\'q', () => {
  const good = sign({ auth_date: String(NOW - 10), user });
  assert.deepEqual(verifyInitData(good, 'boshqa:token', NOW), { ok: false, reason: 'BAD_HASH' });
  const forged = good.replace('777001', '777002'); // boshqa foydalanuvchi ID'si
  assert.equal(verifyInitData(forged, TOKEN, NOW).ok, false);
  const noHash = new URLSearchParams({ auth_date: String(NOW), user }).toString();
  assert.deepEqual(verifyInitData(noHash, TOKEN, NOW), { ok: false, reason: 'NO_HASH' });
  assert.equal(verifyInitData('', TOKEN, NOW).ok, false);
  assert.equal(verifyInitData(undefined, TOKEN, NOW).ok, false);
  assert.equal(verifyInitData(good, '', NOW).ok, false);
});

test('verifyInitData: muddati o\'tgan va kelajak sana', () => {
  assert.deepEqual(verifyInitData(sign({ auth_date: String(NOW - 90000), user }), TOKEN, NOW), { ok: false, reason: 'EXPIRED' });
  assert.deepEqual(verifyInitData(sign({ auth_date: String(NOW + 3600), user }), TOKEN, NOW), { ok: false, reason: 'EXPIRED' });
  assert.ok(verifyInitData(sign({ auth_date: String(NOW - 90000), user }), TOKEN, NOW, 200000).ok);
});

test('verifyInitData: user yo\'q yoki noto\'g\'ri', () => {
  assert.deepEqual(verifyInitData(sign({ auth_date: String(NOW) }), TOKEN, NOW), { ok: false, reason: 'NO_USER' });
  assert.deepEqual(verifyInitData(sign({ auth_date: String(NOW), user: '{"id":"abc"}' }), TOKEN, NOW), { ok: false, reason: 'NO_USER' });
  assert.deepEqual(verifyInitData(sign({ auth_date: String(NOW), user: 'not json' }), TOKEN, NOW), { ok: false, reason: 'NO_USER' });
});

test('resolveModules: rol, yashirilgan va huquq', () => {
  const all = () => true;
  assert.deepEqual(resolveModules('STUDENT', [], all).map((m) => m.key), ['portal', 'homework', 'rewards', 'library', 'help']);
  assert.deepEqual(resolveModules('PARENT', ['help'], all).map((m) => m.key), ['parent']);
  const teacher = resolveModules('TEACHER', [], ([s]) => s !== 'salaries').map((m) => m.key);
  assert.ok(teacher.includes('attendance') && teacher.includes('tasks') && !teacher.includes('salary'));
  assert.ok(!resolveModules('RECEPTION', [], all).some((m) => m.key === 'attendance'));
  assert.ok(MODULE_KEYS.includes('exams'));
});

test('normalizeConfig va validateConfigInput', () => {
  const n = normalizeConfig({ appName: '  EXXO  ', brandColor: '#ABCDEF', logoUrl: 'javascript:alert(1)', hiddenModules: ['tasks', 'xxx', 'tasks'], contact: { phone: '+998', extra: 1 }, foo: 1 });
  assert.equal(n.appName, 'EXXO');
  assert.equal(n.brandColor, '#abcdef');
  assert.equal(n.logoUrl, null);
  assert.deepEqual(n.hiddenModules, ['tasks']);
  assert.equal(n.contact.phone, '+998');
  assert.deepEqual(Object.keys(n.contact).sort(), ['address', 'phone', 'telegram', 'workHours']);
  assert.equal(normalizeConfig(null).brandColor, '#2563eb');
  assert.equal(validateConfigInput({ brandColor: 'red' }).ok, false);
  assert.equal(validateConfigInput({ logoUrl: 'http://x.uz/a.png' }).ok, false);
  assert.equal(validateConfigInput({ hiddenModules: ['nope'] }).ok, false);
  assert.equal(validateConfigInput([]).ok, false);
  assert.ok(validateConfigInput({ brandColor: '#112233', logoUrl: 'https://x.uz/a.png' }).ok);
  assert.equal(safeLogoUrl('data:image/png;base64,AAA'), null);
});

test('readableTextColor', () => {
  assert.equal(readableTextColor('#ffffff'), '#111827');
  assert.equal(readableTextColor('#000000'), '#ffffff');
  assert.equal(readableTextColor('#2563eb'), '#ffffff');
  assert.equal(readableTextColor('bad'), '#ffffff');
});
