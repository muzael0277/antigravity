import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TRIAL_TABS,
  TRIAL_TAB_LABELS,
  TRIAL_STATUS_LABELS,
  buildTrialWarnings,
  conversionStateOf,
  countTrialTabs,
  followUpUrgency,
  isTrialStatus,
  isTrialTab,
  isValidYmd,
  matchesTrialTab,
  parseCreateTrialInput,
  parseRejectTrialInput,
  parseTashkentDateRange,
  parseTrialResultInput,
  parseUpdateTrialInput,
  pickPrimaryTrialForLead,
  tashkentTime,
  tashkentYmd,
  type TrialTabRow,
} from './trial-core.ts';

describe('trial-core: Asia/Tashkent (UTC+5) sanalari va chegaralari', () => {
  it('UTC 18:59 va 19:00 chegarasida Toshkent sanasini to\'g\'ri ajratadi', () => {
    // 18:59:59Z = Toshkentda 23:59:59 (shu kun)
    assert.equal(tashkentYmd('2026-12-19T18:59:59.000Z'), '2026-12-19');
    assert.equal(tashkentTime('2026-12-19T18:59:59.000Z'), '23:59');
    // 19:00:00Z = Toshkentda 00:00:00 (ertasi kun!)
    assert.equal(tashkentYmd('2026-12-19T19:00:00.000Z'), '2026-12-20');
    assert.equal(tashkentTime('2026-12-19T19:00:00.000Z'), '00:00');
  });

  it('Toshkent sana oralig\'ini UTC chegaralariga to\'g\'ri o\'giradi va soxta sanani rad etadi', () => {
    assert.equal(isValidYmd('2026-02-28'), true);
    assert.equal(isValidYmd('2026-02-30'), false);
    assert.equal(parseTashkentDateRange('2026-02-30', null).ok, false);
    assert.equal(parseTashkentDateRange('2026-12-20', '2026-12-19').ok, false);

    const r = parseTashkentDateRange('2026-12-19', '2026-12-19');
    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.data.gte?.toISOString(), '2026-12-18T19:00:00.000Z');
      assert.equal(r.data.lt?.toISOString(), '2026-12-19T19:00:00.000Z');
    }
  });
});

describe('trial-core: 7 ta tab qoidalari va hisoblagichlar', () => {
  // Hozirgi vaqt: 2026-12-19 23:30 Toshkent = 2026-12-19T18:30:00Z
  const now = new Date('2026-12-19T18:30:00.000Z');

  it('7 ta tab yorliqlari va tekshiruvchilari to\'liq', () => {
    assert.equal(TRIAL_TABS.length, 7);
    for (const tab of TRIAL_TABS) {
      assert.equal(isTrialTab(tab), true);
      assert.ok(TRIAL_TAB_LABELS[tab].length > 0);
    }
    assert.equal(isTrialTab('unknown'), false);
    assert.equal(isTrialStatus('ATTENDED'), true);
    assert.equal(isTrialStatus('UNKNOWN'), false);
    assert.equal(TRIAL_STATUS_LABELS.ATTENDED, 'Qatnashdi');
  });

  it('Bugun va Kelgusi: Toshkent yarim tun chegarasini aniq ajratadi', () => {
    // 18:45Z = Toshkentda 23:45 (2026-12-19, bugun va 15 daqiqadan keyin)
    const todayFuture: TrialTabRow = {
      status: 'SCHEDULED',
      scheduledAt: '2026-12-19T18:45:00.000Z',
      leadStatus: 'TRIAL',
    };
    assert.equal(matchesTrialTab(todayFuture, 'today', now), true);
    assert.equal(matchesTrialTab(todayFuture, 'upcoming', now), true);
    assert.equal(matchesTrialTab(todayFuture, 'completed', now), false);

    // 19:15Z = UTC bo'yicha hali 2026-12-19, LEKIN Toshkentda 2026-12-20 00:15 (ertaga!)
    const tomorrowTashkent: TrialTabRow = {
      status: 'SCHEDULED',
      scheduledAt: '2026-12-19T19:15:00.000Z',
      leadStatus: 'TRIAL',
    };
    assert.equal(matchesTrialTab(tomorrowTashkent, 'today', now), false);
    assert.equal(matchesTrialTab(tomorrowTashkent, 'upcoming', now), true);
    assert.equal(matchesTrialTab(tomorrowTashkent, 'completed', now), false);

    // 2026-12-18T20:00Z = UTC bo'yicha kecha, LEKIN Toshkentda 2026-12-19 01:00 (bugun ertalab o'tgan!)
    const todayMorningPast: TrialTabRow = {
      status: 'SCHEDULED',
      scheduledAt: '2026-12-18T20:00:00.000Z',
      leadStatus: 'TRIAL',
    };
    assert.equal(matchesTrialTab(todayMorningPast, 'today', now), true);
    assert.equal(matchesTrialTab(todayMorningPast, 'upcoming', now), false);
    assert.equal(matchesTrialTab(todayMorningPast, 'completed', now), true);
  });

  it('Qatnashgan, Kelmagan, O\'quvchiga aylangan, Rad etilgan va Bekor qilingan holatlarni to\'g\'ri sanaydi', () => {
    const rows: TrialTabRow[] = [
      // 1. Ertaga rejalashtirilgan
      { status: 'SCHEDULED', scheduledAt: '2026-12-20T10:00:00.000Z', leadStatus: 'TRIAL' },
      // 2. Bugun kechqurun (kelgusi + bugun)
      { status: 'SCHEDULED', scheduledAt: '2026-12-19T18:50:00.000Z', leadStatus: 'TRIAL' },
      // 3. Kecha qatnashgan va o'quvchiga aylangan
      {
        status: 'ATTENDED',
        scheduledAt: '2026-12-18T10:00:00.000Z',
        studentId: 'stu-1',
        leadConvertedStudentId: 'stu-1',
        leadStatus: 'ENROLLED',
      },
      // 4. Kecha kelmagan va rad etilgan
      {
        status: 'ABSENT',
        scheduledAt: '2026-12-18T12:00:00.000Z',
        leadStatus: 'LOST',
      },
      // 5. Bekor qilingan (hech qaysi tabga kirmaydi)
      {
        status: 'CANCELLED',
        scheduledAt: '2026-12-19T18:55:00.000Z',
        leadStatus: 'TRIAL',
      },
    ];

    const counts = countTrialTabs(rows, now);
    assert.deepEqual(counts, {
      upcoming: 2,
      today: 1,
      completed: 2,
      attended: 1,
      absent: 1,
      converted: 1,
      rejected: 1,
    });

    assert.equal(conversionStateOf(rows[0]), 'PENDING');
    assert.equal(conversionStateOf(rows[2]), 'CONVERTED');
    assert.equal(conversionStateOf(rows[3]), 'REJECTED');
    assert.equal(conversionStateOf(rows[4]), 'CANCELLED');
  });

  it('O\'quvchiga aylangan yoki LOST lidning kelajakdagi sinovi Kelgusi tabida qolib ketmaydi', () => {
    const convertedFuture: TrialTabRow = {
      status: 'SCHEDULED',
      scheduledAt: '2026-12-22T10:00:00.000Z',
      leadConvertedStudentId: 'stu-9',
      leadStatus: 'ENROLLED',
    };
    assert.equal(matchesTrialTab(convertedFuture, 'upcoming', now), false);
    assert.equal(matchesTrialTab(convertedFuture, 'converted', now), true);

    const rejectedFuture: TrialTabRow = {
      status: 'SCHEDULED',
      scheduledAt: '2026-12-22T10:00:00.000Z',
      leadStatus: 'LOST',
    };
    assert.equal(matchesTrialTab(rejectedFuture, 'upcoming', now), false);
    assert.equal(matchesTrialTab(rejectedFuture, 'rejected', now), true);
  });
});

describe('trial-core: kiritishni tekshirish va o\'tmish cheklovi', () => {
  const now = new Date('2026-12-19T10:00:00.000Z');

  it('yangi sinov yozishda o\'tmishdagi vaqtni rad etadi, admin allowPast istisnosiga ruxsat beradi', () => {
    const past = '2026-12-18T10:00:00.000Z';
    const r1 = parseCreateTrialInput({ leadId: 'l1', scheduledAt: past }, now, { isAdmin: false });
    assert.equal(r1.ok, false);

    // Admin ham allowPast yubormasa tasodifiy o'tmish sanadan himoyalanadi
    const r2 = parseCreateTrialInput({ leadId: 'l1', scheduledAt: past }, now, { isAdmin: true });
    assert.equal(r2.ok, false);

    // Admin allowPast: true bilan 90 kungacha tuzatish kirita oladi
    const r3 = parseCreateTrialInput({ leadId: 'l1', scheduledAt: past, allowPast: true }, now, { isAdmin: true });
    assert.equal(r3.ok, true);

    // Oddiy xodim allowPast: true yuborsa ham o'tmaydi
    const r4 = parseCreateTrialInput({ leadId: 'l1', scheduledAt: past, allowPast: true }, now, { isAdmin: false });
    assert.equal(r4.ok, false);

    // 90 kundan eski vaqt admin uchun ham rad etiladi
    const veryOld = '2026-01-01T10:00:00.000Z';
    const r5 = parseCreateTrialInput({ leadId: 'l1', scheduledAt: veryOld, allowPast: true }, now, { isAdmin: true });
    assert.equal(r5.ok, false);
  });

  it('tahrirlashda scheduledAt yuborilmasa o\'tgan sinovning mas\'ul/izohini yangilashga ruxsat beradi', () => {
    const r = parseUpdateTrialInput({ responsibleId: 'u2', note: 'Qayta bog\'lanildi' }, now);
    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.data.scheduledAt, undefined);
      assert.equal(r.data.responsibleId, 'u2');
      assert.equal(r.data.resultNote, "Qayta bog'lanildi");
    }
  });

  it('davomat natijasi va rad etish sababini qat\'iy tekshiradi', () => {
    assert.equal(parseTrialResultInput({ status: 'SCHEDULED' }, now).ok, false);
    const att = parseTrialResultInput({ status: 'ATTENDED', resultNote: '  Faol qatnashdi  ' }, now);
    assert.equal(att.ok, true);
    if (att.ok) {
      assert.equal(att.data.status, 'ATTENDED');
      assert.equal(att.data.resultNote, 'Faol qatnashdi');
    }

    assert.equal(parseRejectTrialInput({}).ok, false);
    assert.equal(parseRejectTrialInput({ lostNote: '   ' }).ok, false);
    assert.equal(parseRejectTrialInput({ lostReasonId: 'r1' }).ok, true);
    assert.equal(parseRejectTrialInput({ lostNote: 'Vaqt to\'g\'ri kelmadi' }).ok, true);
  });

  it('follow-up eslatma holatini OVERDUE / TODAY / FUTURE ga ajratadi', () => {
    assert.equal(followUpUrgency(null, now), 'NONE');
    assert.equal(followUpUrgency('2026-12-19T09:59:00.000Z', now), 'OVERDUE');
    assert.equal(followUpUrgency('2026-12-19T14:00:00.000Z', now), 'TODAY');
    assert.equal(followUpUrgency('2026-12-20T10:00:00.000Z', now), 'FUTURE');
  });
});

describe('trial-core: guruh sig\'imi, o\'qituvchi bandligi va asosiy sinovni tanlash', () => {
  it('to\'lgan guruh, boshqa dars vaqti va band o\'qituvchi haqida ogohlantiradi', () => {
    // 2026-12-21 14:00 Toshkent = 09:00 UTC
    const scheduledAt = new Date('2026-12-21T09:00:00.000Z');
    const warnings = buildTrialWarnings({
      scheduledAt,
      group: {
        id: 'g1',
        name: 'IELTS-1',
        isActive: true,
        academicStatus: 'ACTIVE',
        capacity: 12,
        memberCount: 12,
        otherTrialsOnDay: 0,
      },
      teacherId: 't1',
      occurrencesOnDay: [
        {
          groupId: 'g1',
          groupName: 'IELTS-1',
          teacherId: 't1',
          roomId: 'r1',
          start: '16:00',
          end: '18:00',
          status: 'SCHEDULED',
        },
        {
          groupId: 'g2',
          groupName: 'General-2',
          teacherId: 't1',
          roomId: 'r2',
          start: '14:00',
          end: '15:30',
          status: 'SCHEDULED',
        },
      ],
      conflictsOnDay: [],
      otherTeacherTrialsOnDay: [],
    });

    assert.ok(warnings.some((w) => w.includes("to'lgan (12/12)")));
    assert.ok(warnings.some((w) => w.includes('16:00–18:00')));
    assert.ok(warnings.some((w) => w.includes('"General-2"')));
  });

  it('pickPrimaryTrialForLead: avval SCHEDULED, bo\'lmasa oxirgi tugaganini, faqat CANCELLED bo\'lsa null qaytaradi', () => {
    const p1 = pickPrimaryTrialForLead([
      { id: '1', status: 'ABSENT', scheduledAt: '2026-12-18T10:00:00Z', groupId: 'g1' },
      { id: '2', status: 'SCHEDULED', scheduledAt: '2026-12-21T10:00:00Z', groupId: 'g2' },
    ]);
    assert.equal(p1?.id, '2');

    const p2 = pickPrimaryTrialForLead([
      { id: '1', status: 'CANCELLED', scheduledAt: '2026-12-21T10:00:00Z', groupId: 'g2' },
    ]);
    assert.equal(p2, null);
  });

  it('bayram kuni, bekor qilingan dars, sinov bilan to\'ladigan sig\'im va o\'qituvchining boshqa sinovini ogohlantiradi', () => {
    const scheduledAt = new Date('2026-12-21T09:00:00.000Z'); // 14:00 Toshkent
    const wHoliday = buildTrialWarnings({
      scheduledAt,
      group: {
        id: 'g1',
        name: 'Math-1',
        isActive: false,
        academicStatus: 'GRADUATED',
        capacity: 5,
        memberCount: 4,
        otherTrialsOnDay: 1,
      },
      teacherId: 't1',
      occurrencesOnDay: [
        {
          groupId: 'g1',
          groupName: 'Math-1',
          teacherId: 't1',
          roomId: 'r1',
          start: '14:00',
          end: '16:00',
          status: 'HOLIDAY',
          holidayName: 'Yangi yil',
        },
      ],
      conflictsOnDay: [
        {
          type: 'room',
          date: '2026-12-21',
          a: { groupId: 'g1', groupName: 'Math-1', start: '14:00', end: '16:00' },
          b: { groupId: 'g9', groupName: 'Physics-9', start: '14:30', end: '16:30' },
        },
      ],
      otherTeacherTrialsOnDay: [
        { id: 'tr-2', leadName: 'Ali Valiyev', scheduledAt: '2026-12-21T09:30:00.000Z' },
      ],
    });

    assert.ok(wHoliday.some((w) => w.includes('faol emas yoki yakunlangan')));
    assert.ok(wHoliday.some((w) => w.includes("sinov o'quvchilari bilan sig'im to'ladi")));
    assert.ok(wHoliday.some((w) => w.includes('Yangi yil')));
    assert.ok(wHoliday.some((w) => w.includes('Xona')));
    assert.ok(wHoliday.some((w) => w.includes('Ali Valiyev')));
  });

  it('vaqti kelmasdan ATTENDED belgilangan sinov Tugagan va Qatnashgan tablariga tushadi', () => {
    const now = new Date('2026-12-19T10:00:00.000Z');
    const earlyMarked: TrialTabRow = {
      status: 'ATTENDED',
      scheduledAt: '2026-12-19T11:00:00.000Z',
      leadStatus: 'TRIAL',
    };
    assert.equal(matchesTrialTab(earlyMarked, 'upcoming', now), false);
    assert.equal(matchesTrialTab(earlyMarked, 'completed', now), true);
    assert.equal(matchesTrialTab(earlyMarked, 'attended', now), true);
    assert.equal(matchesTrialTab(earlyMarked, 'today', now), true);
  });
});
