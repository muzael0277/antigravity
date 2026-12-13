import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'crypto';
import { verifyMetaSignature, parseInbound, maskSecret, clampReply, isSocialChannel } from './social-core.ts';

const secret = 'app-secret-1234567890';
const body = JSON.stringify({ object: 'page', entry: [] });
const sig = 'sha256=' + createHmac('sha256', secret).update(body).digest('hex');

test('to\'g\'ri imzo qabul qilinadi', () => {
  assert.equal(verifyMetaSignature(body, sig, secret), true);
});

test('noto\'g\'ri app secret bilan imzo rad etiladi', () => {
  assert.equal(verifyMetaSignature(body, sig, 'boshqa-secret-xxxxxxxx'), false);
});

test('tana o\'zgargan bo\'lsa imzo rad etiladi', () => {
  assert.equal(verifyMetaSignature(body + ' ', sig, secret), false);
});

test('imzo sarlavhasi yo\'q yoki noto\'g\'ri formatda bo\'lsa rad etiladi', () => {
  assert.equal(verifyMetaSignature(body, null, secret), false);
  assert.equal(verifyMetaSignature(body, sig.replace('sha256=', 'sha1='), secret), false);
  assert.equal(verifyMetaSignature(body, sig, ''), false);
});

test('Facebook Messenger xabari ajratiladi', () => {
  const payload = {
    object: 'page',
    entry: [
      {
        id: '111',
        messaging: [{ sender: { id: 'psid-1' }, message: { mid: 'm.1', text: 'Salom' } }],
      },
    ],
  };
  assert.deepEqual(parseInbound(payload), [
    { channel: 'FACEBOOK', externalId: '111', contactId: 'psid-1', messageId: 'm.1', text: 'Salom', isEcho: false },
  ]);
});

test('Instagram xabari INSTAGRAM kanali bilan ajratiladi', () => {
  const payload = {
    object: 'instagram',
    entry: [{ id: '222', messaging: [{ sender: { id: 'igsid' }, message: { mid: 'x', text: 'Narx?' } }] }],
  };
  const [m] = parseInbound(payload);
  assert.equal(m.channel, 'INSTAGRAM');
  assert.equal(m.text, 'Narx?');
});

test('o\'z xabarimiz aks-sadosi (is_echo) belgilanadi', () => {
  const payload = {
    object: 'instagram',
    entry: [{ id: '222', messaging: [{ sender: { id: '222' }, message: { mid: 'e', text: 'javob', is_echo: true } }] }],
  };
  const [m] = parseInbound(payload);
  assert.equal(m.isEcho, true);
});

test('WhatsApp matnli xabari ajratiladi, matnsiz xabar text=null bo\'ladi', () => {
  const payload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: '999' },
              messages: [
                { id: 'wamid.1', from: '998901234567', type: 'text', text: { body: 'Kurslar qanaqa?' } },
                { id: 'wamid.2', from: '998901234567', type: 'image' },
              ],
            },
          },
        ],
      },
    ],
  };
  const msgs = parseInbound(payload);
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].channel, 'WHATSAPP');
  assert.equal(msgs[0].externalId, '999');
  assert.equal(msgs[0].text, 'Kurslar qanaqa?');
  assert.equal(msgs[1].text, null);
});

test('noma\'lum object va bo\'sh payload bo\'sh ro\'yxat qaytaradi', () => {
  assert.deepEqual(parseInbound({ object: 'user', entry: [] }), []);
  assert.deepEqual(parseInbound(null), []);
  assert.deepEqual(parseInbound('x'), []);
});

test('maxfiy qiymat to\'liq ko\'rsatilmaydi', () => {
  const masked = maskSecret('EAAGabcdefghijklmnopqrstuvwxyz1234');
  assert.ok(!masked.includes('efghijklmnop'));
  assert.ok(masked.startsWith('EAAG'));
  assert.ok(masked.endsWith('1234'));
});

test('uzun javob 1000 belgigacha qisqartiriladi', () => {
  assert.equal(clampReply('a'.repeat(2000)).length, 1000);
  assert.equal(clampReply('  salom  '), 'salom');
});

test('kanal nomi tekshiriladi', () => {
  assert.equal(isSocialChannel('INSTAGRAM'), true);
  assert.equal(isSocialChannel('TELEGRAM'), false);
});
