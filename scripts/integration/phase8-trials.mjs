/**
 * Integratsiya tekshiruvi (HTTP): 8-bosqich — "Sinov darslari" (Trial Lessons) moduli.
 *
 * Qamrov:
 * - 401/403/404 va rol huquqlari (ADMIN, MANAGER, MARKETER, TEACHER, ACCOUNTANT + o'qituvchi doirasi);
 * - markazlararo izolyatsiya (sinov, guruh, o'qituvchi, lid, filial, mas'ul);
 * - yozish, o'tmish sanasi cheklovi (+ admin allowPast istisnosi), Phase 4 sig'im/jadval ogohlantirishlari, tahrirlash, bekor qilish;
 * - davomat natijasi (ATTENDED / ABSENT + izoh), LessonSession bog'lanishi, konversiyagacha User/Attendance yaratilmasligi, tarix (TRIAL_RESULT);
 * - 7 ta tab (Kelgusi, Bugun, Tugagan, Qatnashgan, Kelmagan, O'quvchiga aylangan, Rad etilgan) va hisoblagichlar mosligi;
 * - Asia/Tashkent (UTC+5) kun chegarasi (18:55Z = bugun 23:55 vs 19:10Z = ertaga 00:10);
 * - filtrlar (qidiruv, guruh, o'qituvchi, mas'ul, filial, sana oralig'i);
 * - rad etish (sabab majburiy) va qayta ochish;
 * - konversiya: bir marta, bir martalik parol (no-store), parallel (3 ta bir vaqtda → 1 ta o'quvchi),
 *   band telefon (begona markaz 409, xodim 409, o'z markaz o'quvchisi 409 → linkExisting bilan dublikatsiz bog'lash),
 *   ixtiyoriy GroupStudent qo'shish va to'lgan guruh himoyasi;
 * - eski `PATCH /api/leads { trialAt }` mijozi va `Lead.trialAt` idempotent backfill mosligi;
 * - moliyaviy jadvallar (Charge, ChargeRefund, Payment, PaymentRefund) sinov amallaridan o'zgarmagani.
 *
 * XAVFSIZLIK: faqat ajratilgan TEST bazada ishlaydi (`exxo_upgrade`, `*_test`, `*_itest`). Ulanish satri chop etilmaydi.
 */
import { PrismaClient } from '@prisma/client';
import { SignJWT } from 'jose';

const BASE = process.env.ITEST_BASE_URL || 'http://127.0.0.1:3999';
const dbUrl = process.env.DATABASE_URL || '';
const secretText = process.env.JWT_SECRET || '';

let dbName = '';
try {
  dbName = new URL(dbUrl).pathname.replace(/^\//, '');
} catch {
  /* quyida rad etiladi */
}
if (!/^(exxo_upgrade|.+_test|.+_itest)$/.test(dbName)) {
  console.error(`RAD ETILDI: baza nomi test bazaga o'xshamaydi ("${dbName}"). Production bazaga ulanmang.`);
  process.exit(2);
}
if (secretText.length < 16) {
  console.error('RAD ETILDI: JWT_SECRET (kamida 16 belgi) kerak: server va skript bir xil qiymat ishlatishi shart.');
  process.exit(2);
}
try {
  const ping = await fetch(`${BASE}/api/groups`);
  if (ping.status !== 401) throw new Error(`kutilmagan javob: ${ping.status}`);
} catch (e) {
  console.error(`RAD ETILDI: ${BASE} da ilova ishlamayapti (${e.message}). Avval "next start -p 3999" ni test baza bilan ishga tushiring.`);
  process.exit(2);
}

const prisma = new PrismaClient();
const secret = new TextEncoder().encode(secretText);
const rand = Math.random().toString(36).slice(2, 8);

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  const tail = ok || !detail ? '' : `  -> ${String(detail).slice(0, 600)}`;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${tail}`);
}

async function api(user, method, path, body) {
  const headers = {};
  if (user) {
    const token = await new SignJWT({ userId: user.id, role: user.role, centerId: user.centerId, sv: user.sv ?? 0 })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(secret);
    headers.cookie = `crm_token=${token}`;
  }
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, json };
}

const tashkentYmd = (d = new Date()) => new Date(d.getTime() + 5 * 3600 * 1000).toISOString().slice(0, 10);
const addDaysYmd = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const tashkentAt = (ymd, hhmm) => new Date(`${ymd}T${hhmm}:00+05:00`).toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let phoneSeq = 0;
const phone = () => `+99894${String(((Date.now() + 300_000) % 8_000_000) + phoneSeq++).padStart(7, '0')}`;

const mkCenter = async (tag) => {
  const center = await prisma.center.create({
    data: { name: `ITEST8 ${tag} ${rand}`, slug: `itest8-${tag}-${rand}` },
  });
  const branch = await prisma.branch.create({
    data: { centerId: center.id, name: 'Asosiy', isMain: true },
  });
  const branch2 = await prisma.branch.create({
    data: { centerId: center.id, name: 'Filial 2', isMain: false },
  });
  const mkUser = (role, n, ph = null) =>
    prisma.user.create({
      data: {
        centerId: center.id,
        branchId: branch.id,
        fullName: `${role} ${tag} ${n}`,
        email: `${role.toLowerCase()}${n}.${tag}.${rand}@itest8.local`,
        phone: ph,
        role,
      },
    });
  return { center, branch, branch2, mkUser };
};

const A = await mkCenter('a');
const B = await mkCenter('b');
const cid = A.center.id;

const admin = await A.mkUser('ADMIN', 1);
const manager = await A.mkUser('MANAGER', 1);
const marketer = await A.mkUser('MARKETER', 1);
const accountant = await A.mkUser('ACCOUNTANT', 1);
const teacher1 = await A.mkUser('TEACHER', 1, phone());
const teacher2 = await A.mkUser('TEACHER', 2);
const adminB = await B.mkUser('ADMIN', 1);
const teacherB = await B.mkUser('TEACHER', 1);

async function cleanup() {
  try {
    await prisma.center.deleteMany({ where: { id: { in: [A.center.id, B.center.id] } } });
  } catch (e) {
    console.log(`(tozalash o'tkazib yuborildi: ${String(e.message).split('\n').pop()})`);
  }
}

try {
  // Kurs va guruhlar (sig'im, to'qnashuv va konversiya tekshiruvlari uchun)
  const courseA = await prisma.course.create({
    data: { centerId: cid, branchId: A.branch.id, name: 'IELTS Pro', monthlyFee: 500_000, pricingType: 'MONTHLY' },
  });
  const coursePerLesson = await prisma.course.create({
    data: {
      centerId: cid,
      branchId: A.branch.id,
      name: 'Individual Math',
      monthlyFee: 0,
      pricingType: 'PER_LESSON',
      lessonPrice: 80_000,
    },
  });
  const courseB = await prisma.course.create({
    data: { centerId: B.center.id, branchId: B.branch.id, name: 'B Kurs', monthlyFee: 400_000 },
  });

  const allWeekSchedule = {
    1: { start: '14:00', end: '16:00' },
    2: { start: '14:00', end: '16:00' },
    3: { start: '14:00', end: '16:00' },
    4: { start: '14:00', end: '16:00' },
    5: { start: '14:00', end: '16:00' },
    6: { start: '14:00', end: '16:00' },
    7: { start: '14:00', end: '16:00' },
  };

  // groupOpen: sig'imi 5, bo'sh joy bor
  const groupOpen = await prisma.group.create({
    data: {
      centerId: cid,
      branchId: A.branch.id,
      courseId: courseA.id,
      teacherId: teacher1.id,
      name: 'IELTS-Open',
      daysOfWeek: 'Du-Se-Chor-Pay-Ju-Sha-Ya',
      startTime: '14:00',
      endTime: '16:00',
      scheduleJson: allWeekSchedule,
      capacity: 5,
    },
  });

  // groupFull: sig'imi 1 va 1 ta o'quvchi bor (to'lgan!)
  const groupFull = await prisma.group.create({
    data: {
      centerId: cid,
      branchId: A.branch.id,
      courseId: coursePerLesson.id,
      teacherId: teacher1.id,
      name: 'Math-Full',
      daysOfWeek: 'Du-Se-Chor-Pay-Ju-Sha-Ya',
      startTime: '10:00',
      endTime: '12:00',
      scheduleJson: {
        1: { start: '10:00', end: '12:00' },
        2: { start: '10:00', end: '12:00' },
        3: { start: '10:00', end: '12:00' },
        4: { start: '10:00', end: '12:00' },
        5: { start: '10:00', end: '12:00' },
        6: { start: '10:00', end: '12:00' },
        7: { start: '10:00', end: '12:00' },
      },
      capacity: 1,
    },
  });
  const preStudent = await A.mkUser('STUDENT', 1, phone());
  await prisma.groupStudent.create({
    data: { centerId: cid, groupId: groupFull.id, studentId: preStudent.id },
  });

  const groupTeacher2 = await prisma.group.create({
    data: {
      centerId: cid,
      branchId: A.branch2.id,
      courseId: courseA.id,
      teacherId: teacher2.id,
      name: 'IELTS-T2',
      daysOfWeek: 'Du-Chor-Ju',
      startTime: '16:00',
      endTime: '18:00',
    },
  });

  const groupB = await prisma.group.create({
    data: {
      centerId: B.center.id,
      branchId: B.branch.id,
      courseId: courseB.id,
      teacherId: teacherB.id,
      name: 'B-Group',
      daysOfWeek: 'Du-Chor-Ju',
      startTime: '14:00',
      endTime: '16:00',
    },
  });

  const mkLead = async (u, fullName, extra = {}) => {
    const r = await api(u, 'POST', '/api/leads', { fullName, phone: phone(), ...extra });
    return r.json.lead;
  };

  // Moliyaviy jadvallar dastlabki holati
  const finCount = async () => {
    const [ch, cr, py, pr] = await Promise.all([
      prisma.charge.count({ where: { centerId: cid } }),
      prisma.chargeRefund.count({ where: { centerId: cid } }),
      prisma.payment.count({ where: { centerId: cid } }),
      prisma.paymentRefund.count({ where: { centerId: cid } }),
    ]);
    return ch + cr + py + pr;
  };
  const finBefore = await finCount();

  // ------------------------------------------------------------ 1. Autentifikatsiya va huquqlar (401 / 403 / 404)
  check('kirishsiz GET /api/trials — 401', (await api(null, 'GET', '/api/trials')).status === 401);
  check('kirishsiz POST /api/trials — 401', (await api(null, 'POST', '/api/trials', {})).status === 401);
  check('kirishsiz PATCH /api/trials/x — 401', (await api(null, 'PATCH', '/api/trials/x', {})).status === 401);
  check('kirishsiz POST /api/trials/x/convert — 401', (await api(null, 'POST', '/api/trials/x/convert')).status === 401);
  check('kirishsiz GET /api/trials/warnings — 401', (await api(null, 'GET', '/api/trials/warnings')).status === 401);

  check("o'qituvchi (standart) GET /api/trials — 403", (await api(teacher1, 'GET', '/api/trials')).status === 403);
  check("o'qituvchi POST /api/trials — 403", (await api(teacher1, 'POST', '/api/trials', {})).status === 403);
  check('buxgalter GET /api/trials — 403', (await api(accountant, 'GET', '/api/trials')).status === 403);
  check('marketolog GET /api/trials — 200', (await api(marketer, 'GET', '/api/trials')).status === 200);

  check("mavjud bo'lmagan sinov GET — 404", (await api(admin, 'GET', '/api/trials/yoq-sinov-id')).status === 404);
  check("mavjud bo'lmagan sinov PATCH — 404", (await api(admin, 'PATCH', '/api/trials/yoq-sinov-id', { resultNote: 'x' })).status === 404);
  check("mavjud bo'lmagan sinov convert — 404", (await api(admin, 'POST', '/api/trials/yoq-sinov-id/convert')).status === 404);

  // ------------------------------------------------------------ 2. Yozish, o'tmish cheklovi va Phase 4 ogohlantirishlari
  const today = tashkentYmd();
  const tomorrow = addDaysYmd(today, 1);
  const afterTomorrow = addDaysYmd(today, 2);
  const yesterday = addDaysYmd(today, -1);

  const lead1 = await mkLead(manager, 'Sinov Lid Bir', { courseName: 'IELTS' });

  const pastMgr = await api(manager, 'POST', '/api/trials', {
    leadId: lead1.id,
    scheduledAt: tashkentAt(yesterday, '15:00'),
  });
  check("menejer o'tmish sanaga sinov yoza olmaydi — 400", pastMgr.status === 400);

  const pastMgrForce = await api(manager, 'POST', '/api/trials', {
    leadId: lead1.id,
    scheduledAt: tashkentAt(yesterday, '15:00'),
    allowPast: true,
  });
  check("menejer allowPast:true yuborsa ham rad etiladi — 400", pastMgrForce.status === 400);

  const pastAdmNoFlag = await api(admin, 'POST', '/api/trials', {
    leadId: lead1.id,
    scheduledAt: tashkentAt(yesterday, '15:00'),
  });
  check("admin ham allowPast bayrog'isiz o'tmishga tasodifan yozmaydi — 400", pastAdmNoFlag.status === 400);

  const pastAdmVeryOld = await api(admin, 'POST', '/api/trials', {
    leadId: lead1.id,
    scheduledAt: tashkentAt(addDaysYmd(today, -120), '15:00'),
    allowPast: true,
  });
  check("admin uchun ham 90 kundan eski sana rad etiladi — 400", pastAdmVeryOld.status === 400);

  // Yangi sinov yozish (ertaga 14:00 Toshkent, groupOpen)
  const tr1Res = await api(manager, 'POST', '/api/trials', {
    leadId: lead1.id,
    groupId: groupOpen.id,
    scheduledAt: tashkentAt(tomorrow, '14:00'),
    responsibleId: manager.id,
    followUpAt: tashkentAt(tomorrow, '18:00'),
    followUpNote: 'Darsdan keyin aloqa',
  });
  check(
    'sinov darsi yaratildi, guruhdan kurs va o\'qituvchi olindi',
    tr1Res.status === 201 &&
      tr1Res.json.trial.teacherId === teacher1.id &&
      tr1Res.json.trial.courseName === 'IELTS Pro' &&
      tr1Res.json.trial.responsibleId === manager.id,
    JSON.stringify(tr1Res.json)
  );
  const tr1 = tr1Res.json.trial;

  const lead1After = await prisma.lead.findUnique({ where: { id: lead1.id } });
  check(
    'lid TRIAL bosqichiga o\'tdi va Lead.trialAt/trialGroupId sinxronlandi',
    lead1After?.status === 'TRIAL' &&
      lead1After.trialGroupId === groupOpen.id &&
      lead1After.trialAt?.toISOString() === tr1.scheduledAt,
    JSON.stringify(lead1After)
  );

  // Phase 4 ogohlantirishlari: to'lgan guruh (1/1) va band o'qituvchi (14:00 da IELTS-Open darsi bor!)
  const warnPreview = await api(
    manager,
    'GET',
    `/api/trials/warnings?scheduledAt=${encodeURIComponent(tashkentAt(tomorrow, '14:30'))}&groupId=${groupFull.id}&teacherId=${teacher1.id}`
  );
  check(
    "Phase 4 ogohlantirishi: to'lgan guruh (1/1) va band o'qituvchi aniqlandi",
    warnPreview.status === 200 &&
      warnPreview.json.warnings.some((w) => w.includes("to'lgan (1/1)")) &&
      warnPreview.json.warnings.some((w) => w.includes('IELTS-Open')),
    JSON.stringify(warnPreview.json)
  );

  // Ogohlantirish yozishni to'smaydi (201 + warnings qaytadi)
  const leadWarn = await mkLead(manager, 'Ogohlantirish Lid');
  const trWarnRes = await api(manager, 'POST', '/api/trials', {
    leadId: leadWarn.id,
    groupId: groupFull.id,
    scheduledAt: tashkentAt(afterTomorrow, '14:30'),
  });
  check(
    "to'lgan guruhga sinov yozish 201 va ogohlantirish bilan o'tadi",
    trWarnRes.status === 201 && trWarnRes.json.warnings.some((w) => w.includes("to'lgan")),
    JSON.stringify(trWarnRes.json)
  );

  // ------------------------------------------------------------ 3. Tahrirlash va bekor qilish + bir lidga bir nechta sinov tarixi
  const patch1 = await api(manager, 'PATCH', `/api/trials/${trWarnRes.json.trial.id}`, {
    groupId: groupTeacher2.id,
    scheduledAt: tashkentAt(afterTomorrow, '16:00'),
    resultNote: 'Ikkinchi filialga ko\'chirildi',
  });
  check(
    "sinov tahrirlandi: yangi guruh o'qituvchisi va filiali yangilandi",
    patch1.status === 200 &&
      patch1.json.trial.groupId === groupTeacher2.id &&
      patch1.json.trial.teacherId === teacher2.id &&
      patch1.json.trial.branchId === A.branch2.id,
    JSON.stringify(patch1.json)
  );

  const cancelWarn = await api(manager, 'PATCH', `/api/trials/${trWarnRes.json.trial.id}`, {
    action: 'cancel',
    reason: 'Vaqt o\'zgardi',
  });
  check('sinov bekor qilindi', cancelWarn.status === 200 && cancelWarn.json.trial.status === 'CANCELLED');
  check(
    'bekor qilingach yagona sinovi bor lidning Lead.trialAt ustuni tozalandi',
    (await prisma.lead.findUnique({ where: { id: leadWarn.id } }))?.trialAt === null
  );
  check(
    'ikkinchi marta bekor qilish — 409',
    (await api(manager, 'PATCH', `/api/trials/${trWarnRes.json.trial.id}`, { action: 'cancel' })).status === 409
  );
  check(
    "bekor qilingan sinovga natija qo'yib bo'lmaydi — 409",
    (await api(manager, 'PATCH', `/api/trials/${trWarnRes.json.trial.id}`, { action: 'result', status: 'ATTENDED' })).status === 409
  );

  // Shu lidga ikkinchi sinov yoziladi — tarixda ikkalasi ham saqlanadi
  const trWarn2 = await api(manager, 'POST', '/api/trials', {
    leadId: leadWarn.id,
    groupId: groupTeacher2.id,
    scheduledAt: tashkentAt(afterTomorrow, '16:00'),
  });
  check('bekor qilinganidan keyin shu lidga ikkinchi sinov yozildi', trWarn2.status === 201);
  const leadWarnDetail = await api(manager, 'GET', `/api/leads/${leadWarn.id}`);
  check(
    'lid kartasida sinovlar tarixi (2 ta yozuv) ko\'rinadi',
    leadWarnDetail.status === 200 && leadWarnDetail.json.trials?.length === 2,
    JSON.stringify(leadWarnDetail.json.trials?.length)
  );

  // ------------------------------------------------------------ 4. Eski PATCH /api/leads { trialAt } va DB backfill mosligi
  const legacyDbLead = await prisma.lead.create({
    data: {
      centerId: cid,
      branchId: A.branch.id,
      fullName: 'Eski Baza Lid',
      phone: phone(),
      courseName: 'English',
      status: 'TRIAL',
      trialAt: new Date(tashkentAt(tomorrow, '17:00')),
      trialGroupId: groupOpen.id,
    },
  });
  // Parallel ikki marta GET chaqirilganda ham bitta backfill yozuvi tug'ilishi shart
  await Promise.all([api(admin, 'GET', '/api/trials?tab=upcoming'), api(manager, 'GET', '/api/trials?tab=upcoming')]);
  const backfilledCount = await prisma.trialLesson.count({ where: { centerId: cid, leadId: legacyDbLead.id } });
  check('eski Lead.trialAt idempotent backfill qilindi (dublikatsiz 1 ta yozuv)', backfilledCount === 1, String(backfilledCount));

  const legacyClientLead = await mkLead(manager, 'Eski Mijoz PATCH');
  const legSet = await api(manager, 'PATCH', '/api/leads', {
    id: legacyClientLead.id,
    trialAt: tashkentAt(tomorrow, '19:00'),
    trialGroupId: groupOpen.id,
  });
  check('eski PATCH /api/leads { trialAt } 200 qaytaradi', legSet.status === 200 && !!legSet.json.lead.trialAt);
  const legTrials1 = await prisma.trialLesson.findMany({ where: { centerId: cid, leadId: legacyClientLead.id } });
  check('eski PATCH /api/leads yangi trial_lessons jadvalida SCHEDULED yozuv yaratdi', legTrials1.length === 1 && legTrials1[0].status === 'SCHEDULED');

  const legClear = await api(manager, 'PATCH', '/api/leads', { id: legacyClientLead.id, trialAt: null });
  check('eski PATCH /api/leads { trialAt: null } ishlaydi', legClear.status === 200 && legClear.json.lead.trialAt === null);
  const legTrials2 = await prisma.trialLesson.findMany({ where: { centerId: cid, leadId: legacyClientLead.id } });
  check('eski PATCH { trialAt: null } trial_lessons yozuvini CANCELLED qildi (tarix o\'chmadi)', legTrials2.length === 1 && legTrials2[0].status === 'CANCELLED');

  // ------------------------------------------------------------ 5. Davomat natijasi (ATTENDED / ABSENT), LessonSession va tarix
  // O'tmishdagi 2 ta sinov (admin allowPast bilan): biri ATTENDED, biri ABSENT
  const leadAtt = await mkLead(admin, 'Qatnashgan Lid');
  const leadAbs = await mkLead(admin, 'Kelmagan Lid');

  // Guruhning kechagi LessonSession darsi yaratiladi
  const sessionYesterday = await prisma.lessonSession.create({
    data: { centerId: cid, groupId: groupOpen.id, lessonDate: yesterday, topic: 'Speaking Part 1' },
  });

  const trAtt = (
    await api(admin, 'POST', '/api/trials', {
      leadId: leadAtt.id,
      groupId: groupOpen.id,
      scheduledAt: tashkentAt(yesterday, '14:00'),
      allowPast: true,
    })
  ).json.trial;

  const trAbs = (
    await api(admin, 'POST', '/api/trials', {
      leadId: leadAbs.id,
      groupId: groupOpen.id,
      scheduledAt: tashkentAt(yesterday, '14:00'),
      allowPast: true,
    })
  ).json.trial;

  check(
    "noto'g'ri davomat holati rad etiladi — 400",
    (await api(manager, 'PATCH', `/api/trials/${trAtt.id}`, { action: 'result', status: 'LATE' })).status === 400
  );

  const studentsBeforeResult = await prisma.user.count({ where: { centerId: cid, role: 'STUDENT' } });
  const attRowsBeforeResult = await prisma.attendance.count({ where: { centerId: cid } });

  const markAtt = await api(manager, 'PATCH', `/api/trials/${trAtt.id}`, {
    action: 'result',
    status: 'ATTENDED',
    resultNote: 'B1 daraja, juda faol',
  });
  check(
    'Qatnashdi natijasi saqlandi va LessonSession bog\'landi',
    markAtt.status === 200 &&
      markAtt.json.trial.status === 'ATTENDED' &&
      markAtt.json.trial.resultNote === 'B1 daraja, juda faol' &&
      markAtt.json.trial.lessonSession?.id === sessionYesterday.id,
    JSON.stringify(markAtt.json)
  );

  const markAbs = await api(manager, 'PATCH', `/api/trials/${trAbs.id}`, {
    action: 'result',
    status: 'ABSENT',
    resultNote: 'Telefon ko\'tarmadi',
  });
  check('Kelmadi natijasi saqlandi', markAbs.status === 200 && markAbs.json.trial.status === 'ABSENT');

  check(
    'sinov davomati belgilanganda avtomatik User (STUDENT) va Attendance yaratilmaydi',
    (await prisma.user.count({ where: { centerId: cid, role: 'STUDENT' } })) === studentsBeforeResult &&
      (await prisma.attendance.count({ where: { centerId: cid } })) === attRowsBeforeResult
  );

  const attLeadActs = (await api(manager, 'GET', `/api/leads/${leadAtt.id}`)).json.activities;
  check(
    'natija o\'zgarishi lid tarixiga TRIAL_RESULT sifatida yozildi',
    attLeadActs.some((a) => a.type === 'TRIAL_RESULT' && a.text?.includes('Qatnashdi')),
    JSON.stringify(attLeadActs.map((a) => a.type))
  );

  // ------------------------------------------------------------ 6. Asia/Tashkent chegaralari (Bugun vs Kelgusi)
  // Bugun Toshkentda 23:58 (+05:00) = UTC da 18:58Z; Ertaga Toshkentda 00:05 (+05:00) = UTC da 19:05Z (UTC sanasi BIR XIL!)
  const leadTodayEdge = await mkLead(admin, 'Toshkent Bugun 2358');
  const leadTomorrowEdge = await mkLead(admin, 'Toshkent Ertaga 0005');

  const trTodayEdge = await api(admin, 'POST', '/api/trials', {
    leadId: leadTodayEdge.id,
    scheduledAt: tashkentAt(today, '23:58'),
    allowPast: true,
  });
  const trTomorrowEdge = await api(admin, 'POST', '/api/trials', {
    leadId: leadTomorrowEdge.id,
    scheduledAt: tashkentAt(tomorrow, '00:05'),
  });
  check('Toshkent chegara sinovlari yaratildi', trTodayEdge.status === 201 && trTomorrowEdge.status === 201);

  const todayList = await api(manager, 'GET', '/api/trials?tab=today');
  const todayIds = new Set(todayList.json.trials.map((t) => t.id));
  check(
    'Asia/Tashkent chegarasi: 23:58+05:00 Bugun tabida bor, 00:05+05:00 (ertangi Toshkent kuni, xuddi shu UTC sanasi) Bugun tabida YO\'Q',
    todayIds.has(trTodayEdge.json.trial.id) && !todayIds.has(trTomorrowEdge.json.trial.id),
    JSON.stringify([...todayIds])
  );

  const upcomingList = await api(manager, 'GET', '/api/trials?tab=upcoming');
  const upcomingIds = new Set(upcomingList.json.trials.map((t) => t.id));
  check(
    'Asia/Tashkent chegarasi: ertangi 00:05+05:00 Kelgusi tabida bor',
    upcomingIds.has(trTomorrowEdge.json.trial.id)
  );

  // ------------------------------------------------------------ 7. Rad etish (sabab majburiy) va qayta ochish
  const rejNoReason = await api(manager, 'PATCH', `/api/trials/${trAbs.id}`, { action: 'reject' });
  check('rad etishda sabab majburiy — 400', rejNoReason.status === 400);

  const reasons = todayList.json.reasons;
  const rejOk = await api(manager, 'PATCH', `/api/trials/${trAbs.id}`, {
    action: 'reject',
    lostReasonId: reasons[0].id,
    lostNote: 'Keyingi oyda keladi',
  });
  check(
    'rad etildi: lid LOST holatida va conversionState REJECTED',
    rejOk.status === 200 && rejOk.json.trial.lead.status === 'LOST' && rejOk.json.trial.conversionState === 'REJECTED',
    JSON.stringify(rejOk.json)
  );

  const rejTab1 = await api(manager, 'GET', '/api/trials?tab=rejected');
  check('Rad etilgan tabida ko\'rindi', rejTab1.json.trials.some((t) => t.id === trAbs.id) && rejTab1.json.counts.rejected === rejTab1.json.trials.length);

  // Qayta ochish va yana rad etish (tab testlari uchun bitta rad etilgan qolsin)
  const reopened = await api(manager, 'PATCH', `/api/trials/${trAbs.id}`, { action: 'reopen' });
  check('rad etilgan sinov lidi qayta ochildi', reopened.status === 200 && reopened.json.trial.lead.status === 'TRIAL');
  await api(manager, 'PATCH', `/api/trials/${trAbs.id}`, { action: 'reject', lostReasonId: reasons[0].id });

  // ------------------------------------------------------------ 8. Konversiya: bir marta, parol, parallel (3→1), band telefon, guruhga qo'shish
  check(
    "marketolog o'quvchiga aylantira olmaydi (students.create yo'q) — 403",
    (await api(marketer, 'POST', `/api/trials/${trAtt.id}/convert`)).status === 403
  );

  // To'lgan guruhga (1/1) qo'shish bilan konversiya — 409 va ortiqcha User yaratilmaydi!
  const convFullGroup = await api(manager, 'POST', `/api/trials/${trAtt.id}/convert`, {
    enrollGroupId: groupFull.id,
  });
  check(
    "to'lgan guruhga qo'shib konversiya qilish 409 qaytaradi va chala User yaratmaydi",
    convFullGroup.status === 409 && !(await prisma.lead.findUnique({ where: { id: leadAtt.id } }))?.convertedStudentId
  );

  // Bo'sh joyi bor guruhga qo'shib konversiya qilish
  const conv1 = await api(manager, 'POST', `/api/trials/${trAtt.id}/convert`, {
    enrollGroupId: groupOpen.id,
  });
  check(
    "sinov o'quvchisi aylantirildi: studentCode, bir martalik parol, no-store va guruhga qo'shildi",
    conv1.status === 201 &&
      conv1.headers.get('cache-control') === 'no-store' &&
      !!conv1.json.studentId &&
      !!conv1.json.studentCode &&
      typeof conv1.json.password === 'string' &&
      conv1.json.password.length >= 6 &&
      conv1.json.enrolledGroupId === groupOpen.id,
    JSON.stringify({ ...conv1.json, password: '***' })
  );

  const afterGet = await api(manager, 'GET', `/api/trials/${trAtt.id}`);
  check(
    'keyingi GET so\'rovlarida parol hech qachon qaytmaydi va student bog\'langan',
    afterGet.status === 200 &&
      !JSON.stringify(afterGet.json).includes(conv1.json.password) &&
      afterGet.json.trial.studentId === conv1.json.studentId &&
      afterGet.json.trial.conversionState === 'CONVERTED'
  );

  const enrolledRow = await prisma.groupStudent.findUnique({
    where: { groupId_studentId: { groupId: groupOpen.id, studentId: conv1.json.studentId } },
  });
  check('tanlangan guruhga GroupStudent yozuvi qo\'shildi', !!enrolledRow);

  check(
    'ikkinchi marta konversiya qilish rad etiladi — 409',
    (await api(manager, 'POST', `/api/trials/${trAtt.id}/convert`)).status === 409
  );

  // Parallel konversiya: 3 ta bir vaqtda so'rov → faqat 1 ta o'quvchi!
  const leadPar = await mkLead(manager, 'Parallel Sinov Konversiya');
  const trPar = (
    await api(manager, 'POST', '/api/trials', {
      leadId: leadPar.id,
      scheduledAt: tashkentAt(tomorrow, '12:00'),
    })
  ).json.trial;

  const parRes = await Promise.all(
    [1, 2, 3].map(() => api(manager, 'POST', `/api/trials/${trPar.id}/convert`, { enrollGroupId: groupOpen.id }))
  );
  const par201 = parRes.filter((r) => r.status === 201);
  const par409 = parRes.filter((r) => r.status === 409);
  const parUsers = await prisma.user.count({ where: { centerId: cid, role: 'STUDENT', fullName: 'Parallel Sinov Konversiya' } });
  check(
    '3 ta parallel konversiya → aniq 1 ta 201, 2 ta 409 va bazada 1 ta o\'quvchi',
    par201.length === 1 && par409.length === 2 && parUsers === 1,
    JSON.stringify({ statuses: parRes.map((r) => r.status), parUsers })
  );

  // Band telefon — 1) Boshqa markaz (Center B) o'quvchisining telefoni: 409 (linkExisting bilan ham 409!)
  const foreignTakenPhone = phone();
  const stuInB = await B.mkUser('STUDENT', 9, foreignTakenPhone);
  const leadForeignPhone = await mkLead(manager, 'Begona Markaz Telefoni');
  await prisma.lead.update({ where: { id: leadForeignPhone.id }, data: { phone: foreignTakenPhone } });
  const trForeignPhone = (
    await api(manager, 'POST', '/api/trials', {
      leadId: leadForeignPhone.id,
      scheduledAt: tashkentAt(tomorrow, '13:00'),
    })
  ).json.trial;

  const convForeign1 = await api(manager, 'POST', `/api/trials/${trForeignPhone.id}/convert`);
  const convForeign2 = await api(manager, 'POST', `/api/trials/${trForeignPhone.id}/convert`, { linkExisting: true });
  check(
    "band telefon boshqa markazda bo'lsa 409 (linkExisting bilan ham bog'lanmaydi, ma'lumot sizmaydi)",
    convForeign1.status === 409 &&
      !convForeign1.json.canLinkExisting &&
      convForeign2.status === 409 &&
      !JSON.stringify(convForeign1.json).includes(stuInB.id)
  );

  // Band telefon — 2) Shu markazdagi o'qituvchi (xodim) telefoni: 409
  const leadStaffPhone = await mkLead(manager, 'Xodim Telefoni Lid');
  await prisma.lead.update({ where: { id: leadStaffPhone.id }, data: { phone: teacher1.phone } });
  const trStaffPhone = (
    await api(manager, 'POST', '/api/trials', {
      leadId: leadStaffPhone.id,
      scheduledAt: tashkentAt(tomorrow, '13:30'),
    })
  ).json.trial;
  check(
    "band telefon xodimga tegishli bo'lsa linkExisting bilan ham 409",
    (await api(manager, 'POST', `/api/trials/${trStaffPhone.id}/convert`, { linkExisting: true })).status === 409
  );

  // Band telefon — 3) Shu markazdagi mavjud STUDENT telefoni: avval 409 (canLinkExisting), tasdiq bilan dublikatsiz bog'lanadi!
  const leadSameStuPhone = await mkLead(manager, 'Mavjud Oquvchi Lid');
  await prisma.lead.update({ where: { id: leadSameStuPhone.id }, data: { phone: preStudent.phone } });
  const trSameStu = (
    await api(manager, 'POST', '/api/trials', {
      leadId: leadSameStuPhone.id,
      scheduledAt: tashkentAt(tomorrow, '15:00'),
    })
  ).json.trial;

  const convSameNoConfirm = await api(manager, 'POST', `/api/trials/${trSameStu.id}/convert`);
  check(
    "shu markazda shu telefonli o'quvchi bo'lsa tasdiqsiz 409 va canLinkExisting=true qaytaradi (dublikat yo'q)",
    convSameNoConfirm.status === 409 &&
      convSameNoConfirm.json.canLinkExisting === true &&
      convSameNoConfirm.json.existingStudent?.id === preStudent.id
  );

  const convSameConfirm = await api(manager, 'POST', `/api/trials/${trSameStu.id}/convert`, {
    linkExisting: true,
    enrollGroupId: groupOpen.id,
  });
  const countWithPrePhone = await prisma.user.count({ where: { phone: preStudent.phone } });
  check(
    "linkExisting:true bilan dublikat hisob yaratmasdan mavjud o'quvchiga bog'landi (parol o'zgarmadi)",
    convSameConfirm.status === 200 &&
      convSameConfirm.json.linkedExisting === true &&
      convSameConfirm.json.studentId === preStudent.id &&
      convSameConfirm.json.password === null &&
      countWithPrePhone === 1,
    JSON.stringify(convSameConfirm.json)
  );

  // ------------------------------------------------------------ 9. 7 ta tab va hisoblagichlar + filtrlar
  for (const tab of ['upcoming', 'today', 'completed', 'attended', 'absent', 'converted', 'rejected']) {
    const res = await api(manager, 'GET', `/api/trials?tab=${tab}`);
    check(
      `tab "${tab}": javob 200 va ro'yxat soni counts.${tab} (${res.json.counts?.[tab]}) ga aynan teng`,
      res.status === 200 && res.json.trials.length === res.json.counts[tab],
      `len=${res.json.trials?.length}, count=${res.json.counts?.[tab]}`
    );
  }

  // Filtrlar tekshiruvi
  const byTeacher2 = await api(manager, 'GET', `/api/trials?tab=upcoming&teacherId=${teacher2.id}`);
  check(
    "filtr teacherId: faqat tanlangan o'qituvchi sinovlari qaytadi",
    byTeacher2.status === 200 &&
      byTeacher2.json.trials.length >= 1 &&
      byTeacher2.json.trials.every((t) => t.teacherId === teacher2.id)
  );

  const byBranch2 = await api(manager, 'GET', `/api/trials?tab=upcoming&branchId=${A.branch2.id}`);
  check(
    'filtr branchId: faqat 2-filial sinovlari qaytadi',
    byBranch2.status === 200 &&
      byBranch2.json.trials.length >= 1 &&
      byBranch2.json.trials.every((t) => t.branchId === A.branch2.id)
  );

  const byResp = await api(manager, 'GET', `/api/trials?tab=upcoming&responsibleId=${manager.id}`);
  check(
    "filtr responsibleId: faqat tanlangan mas'ul sinovlari",
    byResp.status === 200 && byResp.json.trials.some((t) => t.id === tr1.id) && byResp.json.trials.every((t) => t.responsibleId === manager.id)
  );

  const bySearch = await api(manager, 'GET', `/api/trials?tab=converted&q=${encodeURIComponent(conv1.json.studentCode)}`);
  check(
    "qidiruv o'quvchi ID (studentCode) bo'yicha topadi",
    bySearch.status === 200 && bySearch.json.trials.length === 1 && bySearch.json.trials[0].id === trAtt.id
  );

  const byDateRange = await api(manager, 'GET', `/api/trials?tab=completed&from=${yesterday}&to=${yesterday}`);
  check(
    'sana oralig\'i filtri (Toshkent kuni bo\'yicha) to\'g\'ri ishlaydi',
    byDateRange.status === 200 && byDateRange.json.trials.every((t) => t.scheduledDateYmd === yesterday)
  );

  check(
    "noto'g'ri sana filtri — 400",
    (await api(manager, 'GET', '/api/trials?from=2026-02-30')).status === 400
  );

  // O'qituvchiga matritsada leads.view berilsa ham faqat o'z guruhi sinovlarini ko'radi
  await prisma.rolePermission.upsert({
    where: { centerId_role: { centerId: cid, role: 'TEACHER' } },
    create: { centerId: cid, role: 'TEACHER', permissions: { leads: ['view'] } },
    update: { permissions: { leads: ['view'] } },
  });
  const teacherScoped = await api(teacher2, 'GET', '/api/trials?tab=upcoming');
  check(
    "o'qituvchi (leads.view berilganda) faqat o'z guruhi sinovlarini ko'radi, boshqa o'qituvchi sinovi sizmaydi",
    teacherScoped.status === 200 &&
      teacherScoped.json.trials.length >= 1 &&
      teacherScoped.json.trials.every((t) => t.teacherId === teacher2.id) &&
      !teacherScoped.json.trials.some((t) => t.id === tr1.id),
    JSON.stringify(teacherScoped.json.trials.map((t) => t.teacherId))
  );
  check(
    "o'qituvchi boshqa o'qituvchi sinovini ID bo'yicha ham ko'ra olmaydi — 404",
    (await api(teacher2, 'GET', `/api/trials/${tr1.id}`)).status === 404
  );
  await prisma.rolePermission.delete({ where: { centerId_role: { centerId: cid, role: 'TEACHER' } } });

  // ------------------------------------------------------------ 10. Markazlararo (Cross-Tenant) izolyatsiya
  const leadB = await mkLead(adminB, 'Markaz B Lid');
  const trB = (
    await api(adminB, 'POST', '/api/trials', {
      leadId: leadB.id,
      groupId: groupB.id,
      scheduledAt: tashkentAt(tomorrow, '14:00'),
    })
  ).json.trial;

  check("B admini A sinovini ko'ra olmaydi — 404", (await api(adminB, 'GET', `/api/trials/${tr1.id}`)).status === 404);
  check("B admini A sinovini o'zgartira olmaydi — 404", (await api(adminB, 'PATCH', `/api/trials/${tr1.id}`, { resultNote: 'hack' })).status === 404);
  check("B admini A sinovini aylantira olmaydi — 404", (await api(adminB, 'POST', `/api/trials/${tr1.id}/convert`)).status === 404);

  check(
    "A admini B lidiga sinov yoza olmaydi — 404",
    (await api(admin, 'POST', '/api/trials', { leadId: leadB.id, scheduledAt: tashkentAt(tomorrow, '15:00') })).status === 404
  );
  check(
    'A admini B guruhiga sinov yoza olmaydi — 400',
    (await api(admin, 'POST', '/api/trials', { leadId: lead1.id, groupId: groupB.id, scheduledAt: tashkentAt(tomorrow, '15:00') })).status === 400
  );
  check(
    "A admini B o'qituvchisini biriktira olmaydi — 400",
    (await api(admin, 'POST', '/api/trials', { leadId: lead1.id, teacherId: teacherB.id, scheduledAt: tashkentAt(tomorrow, '15:00') })).status === 400
  );
  check(
    'A admini B filialini biriktira olmaydi — 400',
    (await api(admin, 'POST', '/api/trials', { leadId: lead1.id, branchId: B.branch.id, scheduledAt: tashkentAt(tomorrow, '15:00') })).status === 400
  );
  check(
    "A admini B mas'ulini biriktira olmaydi — 400",
    (await api(admin, 'POST', '/api/trials', { leadId: lead1.id, responsibleId: adminB.id, scheduledAt: tashkentAt(tomorrow, '15:00') })).status === 400
  );
  check(
    'A admini warnings orqali B guruhini tekshira olmaydi — 400',
    (await api(admin, 'GET', `/api/trials/warnings?scheduledAt=${encodeURIComponent(tashkentAt(tomorrow, '15:00'))}&groupId=${groupB.id}`)).status === 400
  );

  const listB = await api(adminB, 'GET', '/api/trials?tab=upcoming');
  check(
    "B markaz ro'yxatida faqat B sinovi bor, A ma'lumotlari umuman sizmaydi",
    listB.status === 200 &&
      listB.json.trials.length === 1 &&
      listB.json.trials[0].id === trB.id &&
      !JSON.stringify(listB.json).includes(cid)
  );

  // ------------------------------------------------------------ 11. Moliyaviy jadvallar daxlsizligi va audit
  const finAfter = await finCount();
  check(
    'moliyaviy jadvallar (Charge, ChargeRefund, Payment, PaymentRefund) sinov va konversiya amallaridan mutlaqo o\'zgarmadi',
    finBefore === 0 && finAfter === 0,
    `before=${finBefore}, after=${finAfter}`
  );

  await sleep(600);
  const trialAudits = await prisma.auditLog.count({
    where: { centerId: cid, entityType: 'TrialLesson' },
  });
  check('audit jurnaliga TrialLesson amallari yozilgan', trialAudits >= 8, String(trialAudits));
} catch (e) {
  check('skript xatosi', false, e.stack || e.message);
} finally {
  await cleanup();
  await prisma.$disconnect();
}

const okc = results.filter((r) => r.ok).length;
console.log(`\nNatija: ${okc}/${results.length} o'tdi`);
process.exit(okc === results.length ? 0 : 1);
