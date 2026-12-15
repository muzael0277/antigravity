import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideAgent, groupAddressed, ownerPauseUntil, stripMention, type GateInput } from './agent-gate.ts';

const now = new Date('2026-12-15T12:00:00Z');
const base: GateInput = {
  centerPaused: false,
  channelEnabled: true,
  planAllows: true,
  chatMode: 'DEFAULT',
  pausedUntil: null,
  defaultOn: true,
  now,
};

test('decideAgent: hammasi yoqilgan bo‘lsa javob beradi', () => {
  assert.deepEqual(decideAgent(base), { reply: true, reason: 'OK' });
});

test('decideAgent: tartib bo‘yicha to‘xtatuvchi sabablar', () => {
  assert.equal(decideAgent({ ...base, centerPaused: true, chatMode: 'ON' }).reason, 'CENTER_PAUSED');
  assert.equal(decideAgent({ ...base, channelEnabled: false }).reason, 'CHANNEL_OFF');
  assert.equal(decideAgent({ ...base, planAllows: false }).reason, 'PLAN');
  assert.equal(decideAgent({ ...base, chatMode: 'OFF' }).reason, 'CHAT_OFF');
  assert.equal(
    decideAgent({ ...base, chatMode: 'ON', pausedUntil: new Date(now.getTime() + 60_000) }).reason,
    'CHAT_PAUSED'
  );
});

test('decideAgent: pauza tugagach yana javob beradi', () => {
  assert.equal(decideAgent({ ...base, pausedUntil: new Date(now.getTime() - 1) }).reply, true);
});

test('decideAgent: faqat tanlangan chatlar rejimi', () => {
  assert.equal(decideAgent({ ...base, defaultOn: false }).reason, 'NOT_SELECTED');
  assert.equal(decideAgent({ ...base, defaultOn: false, chatMode: 'ON' }).reply, true);
});

test('groupAddressed: MENTION faqat @bot yoki javob, ALL hammasi, buyruqlar emas', () => {
  assert.equal(groupAddressed('MENTION', 'salom hammaga', 'lx_bot', false), false);
  assert.equal(groupAddressed('MENTION', '@LX_bot narxi qancha?', 'lx_bot', false), true);
  assert.equal(groupAddressed('MENTION', 'narxi qancha?', 'lx_bot', true), true);
  assert.equal(groupAddressed('ALL', 'narxi qancha?', 'lx_bot', false), true);
  assert.equal(groupAddressed('ALL', '/start', 'lx_bot', false), false);
  assert.equal(groupAddressed('OFF', '@lx_bot salom', 'lx_bot', true), false);
});

test('stripMention va ownerPauseUntil', () => {
  assert.equal(stripMention('@LX_bot  narxi qancha?', 'lx_bot'), 'narxi qancha?');
  assert.equal(ownerPauseUntil(0, now), null);
  assert.equal(ownerPauseUntil(30, now)?.toISOString(), '2026-12-15T12:30:00.000Z');
  assert.equal(ownerPauseUntil(99999, now)?.toISOString(), '2026-12-16T12:00:00.000Z');
});
