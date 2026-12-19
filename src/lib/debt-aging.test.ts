import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AGING_BUCKETS,
  allocateDebt,
  bucketOf,
  chargeDue,
  cooldownSince,
  daysBetween,
  debtAge,
  followUpState,
  isRealYmd,
  parseCooldownDays,
  parseContactInput,
  reminderRef,
  summarizeAging,
} from './debt-aging.ts';

const STATUSES = ['NONE', 'NO_ANSWER', 'CALLED', 'PROMISED', 'PARTIAL', 'POSTPONED', 'RESOLVED', 'REFUSED'];

test('isRealYmd: mavjud bo\'lmagan sana rad etiladi', () => {
  assert.equal(isRealYmd('2026-12-19'), true);
  assert.equal(isRealYmd('2026-02-30'), false);
  assert.equal(isRealYmd('2026-13-01'), false);
  assert.equal(isRealYmd('19.12.2026'), false);
  assert.equal(isRealYmd(null), false);
});

test('bucketOf: oraliq chegaralari', () => {
  const k = (n: number) => bucketOf(n).key;
  assert.equal(k(-5), 'CURRENT');
  assert.equal(k(0), 'CURRENT');
  assert.equal(k(1), 'D1_7');
  assert.equal(k(7), 'D1_7');
  assert.equal(k(8), 'D8_15');
  assert.equal(k(15), 'D8_15');
  assert.equal(k(16), 'D16_30');
  assert.equal(k(30), 'D16_30');
  assert.equal(k(31), 'D31_60');
  assert.equal(k(60), 'D31_60');
  assert.equal(k(61), 'D60P');
  assert.equal(k(900), 'D60P');
  assert.equal(AGING_BUCKETS.length, 6);
});

test('daysBetween', () => {
  assert.equal(daysBetween('2026-12-01', '2026-12-19'), 18);
  assert.equal(daysBetween('2026-12-19', '2026-12-19'), 0);
  assert.equal(daysBetween('2026-12-20', '2026-12-19'), -1);
});

test('allocateDebt: to\'lov eng eski hisobni avval yopadi (FIFO)', () => {
  const charges = [
    { id: 'b', due: '2026-11-01', net: 300 },
    { id: 'a', due: '2026-10-01', net: 300 },
    { id: 'c', due: '2026-12-01', net: 300 },
  ];
  // jami 900, qarz 500 => kredit 400: a to'liq (300) + b dan 100
  const parts = allocateDebt(charges, 500);
  assert.deepEqual(parts, [
    { id: 'b', due: '2026-11-01', unpaid: 200 },
    { id: 'c', due: '2026-12-01', unpaid: 300 },
  ]);
  assert.equal(parts.reduce((s, p) => s + p.unpaid, 0), 500);
});

test('allocateDebt: kredit yo\'q = hammasi to\'lanmagan; qarz 0 = bo\'sh', () => {
  const charges = [
    { id: 'a', due: '2026-10-01', net: 100 },
    { id: 'b', due: '2026-11-01', net: 50 },
  ];
  assert.equal(allocateDebt(charges, 150).reduce((s, p) => s + p.unpaid, 0), 150);
  assert.deepEqual(allocateDebt(charges, 0), []);
  assert.deepEqual(allocateDebt([], 100), []);
});

test('allocateDebt: yig\'indi doim qarzga teng (hisobdan ortiq qoldiq eng eskiga)', () => {
  const parts = allocateDebt([{ id: 'a', due: '2026-10-01', net: 100 }], 130);
  assert.equal(parts.reduce((s, p) => s + p.unpaid, 0), 130);
  assert.equal(parts[0].id, 'a');
});

test('allocateDebt: nol va manfiy sof hisoblar e\'tiborga olinmaydi', () => {
  const parts = allocateDebt(
    [
      { id: 'z', due: '2026-09-01', net: 0 },
      { id: 'n', due: '2026-09-02', net: -10 },
      { id: 'a', due: '2026-10-01', net: 100 },
    ],
    100
  );
  assert.deepEqual(parts, [{ id: 'a', due: '2026-10-01', unpaid: 100 }]);
});

test('debtAge: eng eski to\'lanmagan qism bo\'yicha yosh va oraliqlar', () => {
  const parts = [
    { id: 'a', due: '2026-10-20', unpaid: 100 }, // 60 kun
    { id: 'b', due: '2026-12-10', unpaid: 200 }, // 9 kun
    { id: 'c', due: '2026-12-25', unpaid: 50 }, // muddati kelmagan
  ];
  const r = debtAge(parts, '2026-12-19');
  assert.equal(r.oldestDue, '2026-10-20');
  assert.equal(r.ageDays, 60);
  assert.equal(r.bucket, 'D31_60');
  assert.equal(r.byBucket.D31_60, 100);
  assert.equal(r.byBucket.D8_15, 200);
  assert.equal(r.byBucket.CURRENT, 50);
  assert.equal(r.byBucket.D1_7, 0);
});

test('debtAge: bo\'sh ro\'yxat', () => {
  const r = debtAge([], '2026-12-19');
  assert.equal(r.oldestDue, null);
  assert.equal(r.ageDays, 0);
  assert.equal(r.bucket, 'CURRENT');
});

test('chargeDue: davr boshi + imtiyozli kunlar, zaxira variantlari', () => {
  assert.equal(chargeDue({ periodStart: '2026-12-01', period: '2026-12', createdYmd: '2026-12-05' }, 3), '2026-12-04');
  assert.equal(chargeDue({ periodStart: null, period: '2026-12', createdYmd: '2026-12-05' }, 0), '2026-12-01');
  assert.equal(chargeDue({ periodStart: null, period: '2026-12-07', createdYmd: '2026-12-09' }, 0), '2026-12-07');
  assert.equal(chargeDue({ periodStart: null, period: 'PKG-2', createdYmd: '2026-12-09' }, 2), '2026-12-11');
  assert.equal(chargeDue({ periodStart: null, period: null, createdYmd: '2026-12-09' }, -5), '2026-12-09');
});

test('summarizeAging: oraliq bo\'yicha summa va o\'quvchilar soni', () => {
  const z = { CURRENT: 0, D1_7: 0, D8_15: 0, D16_30: 0, D31_60: 0, D60P: 0 };
  const rows = summarizeAging([
    { ...z, D1_7: 100, D60P: 50 },
    { ...z, D1_7: 40 },
  ]);
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(by.D1_7.amount, 140);
  assert.equal(by.D1_7.students, 2);
  assert.equal(by.D60P.students, 1);
  assert.equal(by.D8_15.amount, 0);
  assert.equal(rows.length, 6);
});

test('followUpState: va\'da buzilgan, keyingi bog\'lanish muddati', () => {
  const today = '2026-12-19';
  assert.deepEqual(followUpState({ status: 'PROMISED', promisedDate: '2026-12-18', nextContactAt: null }, today), {
    followUpDue: false,
    brokenPromise: true,
  });
  assert.deepEqual(followUpState({ status: 'PROMISED', promisedDate: '2026-12-19', nextContactAt: '2026-12-19' }, today), {
    followUpDue: true,
    brokenPromise: false,
  });
  assert.deepEqual(followUpState({ status: 'RESOLVED', promisedDate: '2026-12-01', nextContactAt: '2026-12-01' }, today), {
    followUpDue: false,
    brokenPromise: false,
  });
});

test('parseContactInput: to\'g\'ri kirish', () => {
  const r = parseContactInput(
    { contactStatus: 'PROMISED', promisedDate: '2026-12-25', nextContactAt: '2026-12-24', note: '  yo\'q  ', promisedAmount: '500000', channel: 'CALL', responsibleId: 'u1' },
    STATUSES,
    '2026-12-19'
  );
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.data.status, 'PROMISED');
    assert.equal(r.data.promisedAmount, 500000);
    assert.equal(r.data.note, "yo'q");
    assert.equal(r.data.channel, 'CALL');
    assert.equal(r.data.responsibleId, 'u1');
  }
});

test('parseContactInput: xatolar', () => {
  const t = '2026-12-19';
  assert.equal(parseContactInput({ contactStatus: 'WTF' }, STATUSES, t).ok, false);
  assert.equal(parseContactInput({ contactStatus: 'PROMISED' }, STATUSES, t).ok, false); // sana yo'q
  assert.equal(parseContactInput({ contactStatus: 'CALLED', nextContactAt: '2026-12-01' }, STATUSES, t).ok, false); // o'tmish
  assert.equal(parseContactInput({ contactStatus: 'CALLED', nextContactAt: '2026-02-30' }, STATUSES, t).ok, false);
  assert.equal(parseContactInput({ contactStatus: 'CALLED', channel: 'REMINDER' }, STATUSES, t).ok, false);
  assert.equal(parseContactInput({ contactStatus: 'CALLED', channel: 'PIGEON' }, STATUSES, t).ok, false);
  assert.equal(parseContactInput({ contactStatus: 'PROMISED', promisedDate: '2026-12-25', promisedAmount: -5 }, STATUSES, t).ok, false);
  assert.equal(parseContactInput({}, STATUSES, t).ok, false);
});

test('parseContactInput: mas\'ul menejerni olib tashlash va o\'zgartirmaslik', () => {
  const t = '2026-12-19';
  const rm = parseContactInput({ responsibleId: null }, STATUSES, t);
  assert.ok(rm.ok);
  if (rm.ok) assert.equal(rm.data.responsibleId, null);
  const keep = parseContactInput({ note: 'izoh' }, STATUSES, t);
  assert.ok(keep.ok);
  if (keep.ok) assert.equal(keep.data.responsibleId, undefined);
});

test('eslatma: kutish kunlari va kalit', () => {
  assert.equal(parseCooldownDays(undefined), 3);
  assert.equal(parseCooldownDays(0), 0);
  assert.equal(parseCooldownDays(30), 30);
  assert.equal(parseCooldownDays(31), null);
  assert.equal(parseCooldownDays(-1), null);
  assert.equal(parseCooldownDays(1.5), null);
  const now = new Date('2026-12-19T12:00:00Z');
  assert.equal(cooldownSince(now, 3).toISOString(), '2026-12-16T12:00:00.000Z');
  assert.equal(reminderRef('2026-12-19', 's1'), 'REM:2026-12-19/s1');
});
