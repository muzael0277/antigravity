/**
 * Integratsiya tekshiruvi (HTTP): 18-bosqich — xabar avtomatizatsiyasi.
 *
 * Qamrov: yangi hodisalar (ro'yxatdan o'tish, kechikish, uy vazifasi, jadval o'zgarishi, sinov darsi eslatmasi,
 * yaqinlashayotgan to'lov, guruh tugashi); qoida tekshiruvi; ko'rib chiqish va SMS qismlari; taxminiy son; takror yubormaslik
 * (cron ikki marta); jim soatlar (navbat → tugagach yuborish); qayta urinish (urinishlar chegarasi, foydasiz xatolar, parallel);
 * ruxsatlar va markazlararo izolyatsiya. HAQIQIY XABAR YUBORILMAYDI: SMS kalitlari yo'q (sinov rejimi), Telegram bot ulanmagan.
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
  console.error('RAD ETILDI: JWT_SECRET (kamida 16 belgi) kerak.');
  process.exit(2);
}
try {
  const ping = await fetch(`${BASE}/api/groups`);
  if (ping.status !== 401) throw new Error(`kutilmagan javob: ${ping.status}`);
} catch (e) {
  console.error(`RAD ETILDI: ${BASE} da ilova ishlamayapti (${e.message}).`);
  process.exit(2);
}

const prisma = new PrismaClient();
const secret = new TextEncoder().encode(secretText);
const rand = Math.random().toString(36).slice(2, 8);
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${ok || !detail ? '' : `  -> ${String(detail).slice(0, 600)}`}`);
}

async function raw(user, method, path, body, isForm = false) {
  const headers = {};
  if (user) {
    const token = await new SignJWT({ userId: user.id, role: user.role, centerId: user.centerId, sv: user.sv ?? 0 })
      .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('1h').sign(secret);
    headers.cookie = `crm_token=${token}`;
  }
  if (body !== undefined && !isForm) headers['content-type'] = 'application/json';
  return fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : isForm ? body : JSON.stringify(body) });
}
async function api(user, method, path, body) {
  const res = await raw(user, method, path, body);
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}



const CRON = process.env.CRON_SECRET || '';
const mkCenter = async (tag) => {
  const center = await prisma.center.create({ data: { name: `ITEST18 ${tag} ${rand}`, slug: `itest18-${tag}-${rand}` } });
  const branch = await prisma.branch.create({ data: { centerId: center.id, name: 'Asosiy', isMain: true } });
  const mkUser = (role, n, extra = {}) =>
    prisma.user.create({ data: { centerId: center.id, branchId: branch.id, fullName: `${role} ${tag} ${n} ${rand}`, email: `${role.toLowerCase()}${n}.${tag}.${rand}@itest18.local`, role, ...extra } });
  return { center, branch, mkUser };
};
let phoneSeq = Math.floor(1000000 + Math.random() * 8000000);
const phone = () => `+99893${String(phoneSeq++).padStart(7, '0')}`;
const A = await mkCenter('a');
const B = await mkCenter('b');
const cid = A.center.id;
const admin = await A.mkUser('ADMIN', 1);
const teacher = await A.mkUser('TEACHER', 1);
const student = await A.mkUser('STUDENT', 1, { studentCode: `M1${rand}`, phone: phone() });
const adminB = await B.mkUser('ADMIN', 1);
const stuB = await B.mkUser('STUDENT', 1, { phone: phone() });
async function cleanup() {
  try { await prisma.center.deleteMany({ where: { id: { in: [A.center.id, B.center.id] } } }); } catch (e) { console.log(`(tozalash o'tkazib yuborildi: ${String(e.message).split('\n').pop()})`); }
}
const ymdTashkent = (d = new Date()) => { const t = new Date(d.getTime() + 5 * 3600e3); return t.toISOString().slice(0, 10); };
const addDays = (ymd, n) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const TODAY = ymdTashkent();
const dow = (ymd) => { const d = new Date(`${ymd}T00:00:00Z`).getUTCDay(); return d === 0 ? 7 : d; };
let lessonDay = TODAY; while (![1, 3, 5].includes(dow(lessonDay))) lessonDay = addDays(lessonDay, -1);
let futureLesson = addDays(TODAY, 1); while (![1, 3, 5].includes(dow(futureLesson))) futureLesson = addDays(futureLesson, 1);
const hm = (d = new Date()) => { const t = new Date(d.getTime() + 5 * 3600e3); return t.toISOString().slice(11, 16); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitLogs(where, n = 1, ms = 6000) {
  const t0 = Date.now();
  for (;;) {
    const rows = await prisma.messageLog.findMany({ where: { centerId: cid, ...where } });
    if (rows.length >= n || Date.now() - t0 > ms) return rows;
    await sleep(250);
  }
}
let ruleDefaults = null;
const putRule = async (user, event, extra = {}) => {
  ruleDefaults ??= Object.fromEntries(((await api(user, 'GET', '/api/messages/rules')).json.rules ?? []).map((r) => [r.event, r]));
  const d = ruleDefaults[event] ?? {};
  return api(user, 'PATCH', '/api/messages/rules', { event, enabled: true, sendSms: true, sendTelegram: false, toStudent: true, toParent: false, studentText: d.studentText, parentText: d.parentText, daysOfMonth: d.daysOfMonth, daysBefore: d.daysBefore, ...extra });
};
const cron = () => fetch(`${BASE}/api/cron/messages`, { method: 'POST', headers: { authorization: `Bearer ${CRON}` } }).then((r) => r.json());

try {
  const course = await prisma.course.create({ data: { centerId: cid, name: 'Kurs', monthlyFee: 300000 } });
  const group = await prisma.group.create({ data: { centerId: cid, branchId: A.branch.id, courseId: course.id, teacherId: teacher.id, name: `Guruh ${rand}`, daysOfWeek: '1,3,5', startTime: '10:00', endTime: '11:00', scheduleJson: { 1: { start: '10:00', end: '11:00' }, 3: { start: '10:00', end: '11:00' }, 5: { start: '10:00', end: '11:00' } }, endDate: addDays(TODAY, 3) } });
  await prisma.groupStudent.create({ data: { centerId: cid, groupId: group.id, studentId: student.id } });

  // ---------- Qoidalar ----------
  const rules = await api(admin, 'GET', '/api/messages/rules');
  const evs = (rules.json.rules ?? []).map((r) => r.event);
  check("qoidalar ro'yxatida 13 ta hodisa (yangilari bilan)", evs.length >= 13 && ['REGISTRATION', 'TRIAL_REMINDER', 'LATE', 'UPCOMING_PAYMENT', 'SUBSCRIPTION_EXPIRY', 'EXAM_RESULT', 'NEW_HOMEWORK', 'SCHEDULE_CHANGE'].every((e) => evs.includes(e)), evs.join());
  check("o'quvchi qoidalarga kira olmaydi", (await api(student, 'GET', '/api/messages/rules')).status === 403);
  check("'necha kun oldin' noto'g'ri → 400", (await putRule(admin, 'TRIAL_REMINDER', { daysBefore: 99 })).status === 400);
  check("UPCOMING_PAYMENT kunlari noto'g'ri → 400", (await putRule(admin, 'UPCOMING_PAYMENT', { daysOfMonth: '40' })).status === 400);
  ruleDefaults = null;
  check("noma'lum o'zgaruvchi → 400", (await putRule(admin, 'REGISTRATION', { studentText: 'Salom {ism}' })).status === 400);

  // ---------- Ko'rib chiqish va taxmin ----------
  const pv = await api(admin, 'POST', '/api/messages/preview', { event: 'TRIAL_REMINDER' });
  check("ko'rib chiqish: namunaviy qiymatlar, o'zgaruvchi qolmaydi, SMS qismlari", pv.status === 200 && !pv.json.student.text.includes('{') && pv.json.student.sms.parts >= 1 && pv.json.student.sms.chars > 10, JSON.stringify(pv.json).slice(0, 300));
  const pvLong = await api(admin, 'POST', '/api/messages/preview', { event: 'PAYMENT', studentText: 'x'.repeat(400) });
  check('uzun matn: 3 qism (153 dan)', pvLong.json.student.sms.parts === 3, JSON.stringify(pvLong.json.student.sms));
  const pvUnk = await api(admin, 'POST', '/api/messages/preview', { event: 'PAYMENT', studentText: 'Salom {ism}' });
  check("noma'lum o'zgaruvchi ko'rinadi", pvUnk.json.student.unknown?.includes('ism'));
  check("voqea bo'yicha hodisada taxmin yo'q (null)", pvUnk.json.estimate === null);
  check("noto'g'ri hodisa 400", (await api(admin, 'POST', '/api/messages/preview', { event: 'X' })).status === 400);
  check("o'quvchi ko'rib chiqa olmaydi", (await api(student, 'POST', '/api/messages/preview', { event: 'PAYMENT' })).status === 403);
  const before = await prisma.messageLog.count({ where: { centerId: cid } });
  const est = await api(admin, 'POST', '/api/messages/preview', { event: 'SUBSCRIPTION_EXPIRY', daysBefore: 3, toStudent: true });
  check("guruh tugashi taxmini: 1 nomzod, 1 xabar", est.json.estimate?.candidates === 1 && est.json.estimate.messages === 1 && est.json.estimate.smsParts >= 1, JSON.stringify(est.json.estimate));
  check("taxmin hech narsa yozmaydi/yubormaydi", (await prisma.messageLog.count({ where: { centerId: cid } })) === before);

  // ---------- Voqea bo'yicha hodisalar ----------
  await putRule(admin, 'REGISTRATION', { studentText: "{school}: {student}, xush kelibsiz!" });
  const reg = await api(admin, 'POST', '/api/users', { fullName: `Yangi Oquvchi ${rand}`, phone: phone(), role: 'STUDENT', password: 'Test12345!' });
  check("o'quvchi yaratildi", reg.status === 201, JSON.stringify(reg.json));
  const regLogs = await waitLogs({ event: 'REGISTRATION' });
  check("ro'yxatdan o'tish xabari (sinov rejimi, haqiqiy yuborilmagan)", regLogs.length === 1 && regLogs[0].status === 'DRY_RUN' && regLogs[0].channel === 'SMS' && regLogs[0].text.includes('xush kelibsiz'), JSON.stringify(regLogs.map((l) => [l.status, l.text])));

  await putRule(admin, 'LATE');
  await prisma.attendance.deleteMany({ where: { centerId: cid } });
  const att = await api(admin, 'POST', '/api/attendance', { groupId: group.id, lessonDate: lessonDay, records: [{ studentId: student.id, status: 'LATE' }] });
  check('davomat saqlandi (kechikdi)', att.status === 200, JSON.stringify(att.json));
  const lateLogs = await waitLogs({ event: 'LATE' });
  check('kechikish xabari', lateLogs.length === 1 && lateLogs[0].status === 'DRY_RUN' && lateLogs[0].text.includes('kechikdingiz'), JSON.stringify(lateLogs.map((l) => l.text)));
  await api(admin, 'POST', '/api/attendance', { groupId: group.id, lessonDate: lessonDay, records: [{ studentId: student.id, status: 'LATE' }] });
  await sleep(800);
  check('davomatni qayta saqlash xabarni takrorlamaydi', (await prisma.messageLog.count({ where: { centerId: cid, event: 'LATE' } })) === 1);

  await putRule(admin, 'NEW_HOMEWORK');
  const fd = new FormData(); fd.set('groupId', group.id); fd.set('title', `Vazifa ${rand}`); fd.set('type', 'HOMEWORK'); fd.set('dueDate', addDays(TODAY, 5));
  const asg = await raw(admin, 'POST', '/api/assignments', fd, true);
  check('vazifa yaratildi', asg.status === 201, String(asg.status));
  const hwLogs = await waitLogs({ event: 'NEW_HOMEWORK' });
  check('uy vazifasi xabari: guruh, nom, muddat', hwLogs.length === 1 && hwLogs[0].text.includes(`Vazifa ${rand}`) && hwLogs[0].text.includes(group.name), JSON.stringify(hwLogs.map((l) => l.text)));

  await putRule(admin, 'SCHEDULE_CHANGE');
  const exc = await api(admin, 'POST', `/api/groups/${group.id}/exceptions`, { type: 'CANCELLED', date: futureLesson, reason: 'Bayram' });
  check('dars bekor qilindi', exc.status === 201, JSON.stringify(exc.json));
  const scLogs = await waitLogs({ event: 'SCHEDULE_CHANGE' });
  check("jadval o'zgarishi xabari", scLogs.length === 1 && scLogs[0].text.includes(futureLesson), JSON.stringify(scLogs.map((l) => l.text)));

  // ---------- Kunlik hodisalar ----------
  await putRule(admin, 'SUBSCRIPTION_EXPIRY', { daysBefore: 3 });
  await putRule(admin, 'UPCOMING_PAYMENT', { daysOfMonth: '' });
  await putRule(admin, 'TRIAL_REMINDER', { daysBefore: 1, toStudent: true });
  const lead = await prisma.lead.create({ data: { centerId: cid, fullName: `Lid ${rand}`, phone: phone() } });
  const tomorrow = addDays(TODAY, 1);
  await prisma.trialLesson.create({ data: { centerId: cid, leadId: lead.id, groupId: group.id, courseName: 'Ingliz', scheduledAt: new Date(`${tomorrow}T15:00:00+05:00`), status: 'SCHEDULED' } });
  const upcomingEst = await api(admin, 'POST', '/api/messages/preview', { event: 'UPCOMING_PAYMENT', daysOfMonth: '' });
  check("yaqinlashayotgan to'lov taxmini: faol oylik guruh a'zosi (balans 0 < 300 000)", upcomingEst.json.estimate?.candidates >= 1, JSON.stringify(upcomingEst.json.estimate));
  const c1 = await cron();
  const daily1 = await prisma.messageLog.findMany({ where: { centerId: cid, event: { in: ['SUBSCRIPTION_EXPIRY', 'UPCOMING_PAYMENT', 'TRIAL_REMINDER'] } } });
  const byEv = (e) => daily1.filter((l) => l.event === e);
  check('guruh tugashi xabari (o\'quvchiga)', byEv('SUBSCRIPTION_EXPIRY').length === 1 && byEv('SUBSCRIPTION_EXPIRY')[0].userId === student.id, JSON.stringify(c1).slice(0, 200));
  check("yaqinlashayotgan to'lov xabari", byEv('UPCOMING_PAYMENT').some((l) => l.userId === student.id));
  const tr = byEv('TRIAL_REMINDER').find((l) => l.recipientType === 'LEAD');
  check('sinov darsi eslatmasi lidga: sana va vaqt (15:00)', !!tr && tr.leadId === lead.id && tr.text.includes('15:00') && tr.text.includes(tomorrow.split('-').reverse().join('.')), JSON.stringify(byEv('TRIAL_REMINDER').map((l) => l.text)));
  check("kunlik xabarlar sinov rejimida (haqiqiy yuborilmagan)", daily1.every((l) => l.status === 'DRY_RUN'));
  const total1 = await prisma.messageLog.count({ where: { centerId: cid } });
  await cron();
  check('cron ikkinchi marta: takror xabar yo\'q (dedupe)', (await prisma.messageLog.count({ where: { centerId: cid } })) === total1);
  const cancelledTrial = await prisma.trialLesson.create({ data: { centerId: cid, leadId: lead.id, scheduledAt: new Date(`${tomorrow}T16:00:00+05:00`), status: 'CANCELLED' } });
  await cron();
  check('bekor qilingan sinov darsiga eslatma yo\'q', !(await prisma.messageLog.findFirst({ where: { centerId: cid, dedupeKey: { contains: `trial:${cancelledTrial.id}` } } })));

  // ---------- Jim soatlar ----------
  check("jim soat noto'g'ri → 400", (await api(admin, 'PUT', '/api/messages/quiet', { from: '25:00', to: '08:00' })).status === 400);
  check("jim soat faqat admin (o'quvchi 403)", (await api(student, 'PUT', '/api/messages/quiet', { from: '22:00', to: '08:00' })).status === 403);
  const nowT = new Date();
  const from = hm(new Date(nowT.getTime() - 3600e3)), to = hm(new Date(nowT.getTime() + 3600e3));
  const qp = await api(admin, 'PUT', '/api/messages/quiet', { from, to });
  check('jim soat saqlandi va hozir faol', qp.status === 200 && (await api(admin, 'GET', '/api/messages/quiet')).json.quietNow === true, JSON.stringify(qp.json));
  const reg2 = await api(admin, 'POST', '/api/users', { fullName: `Jim Soat ${rand}`, phone: phone(), role: 'STUDENT', password: 'Test12345!' });
  const queued = await waitLogs({ event: 'REGISTRATION', status: 'QUEUED' });
  check('jim soatda xabar navbatga qo\'yildi (yuborilmadi)', reg2.status === 201 && queued.length === 1 && queued[0].sentAt === null, JSON.stringify(queued.map((l) => l.status)));
  check('cron jim soatda navbatni yubormaydi', (await cron()) && (await prisma.messageLog.count({ where: { centerId: cid, status: 'QUEUED' } })) === 1);
  const off = await api(admin, 'PUT', '/api/messages/quiet', { from: '', to: '' });
  check("jim soat o'chirilganda navbat yuborildi", off.status === 200 && off.json.flushed === 1 && (await prisma.messageLog.findUnique({ where: { id: queued[0].id } })).status === 'DRY_RUN', JSON.stringify(off.json));
  // tugagan oraliq
  const past = await api(admin, 'PUT', '/api/messages/quiet', { from: hm(new Date(nowT.getTime() - 7200e3)), to: hm(new Date(nowT.getTime() - 3600e3)) });
  check("hozirgi vaqtni qamramagan oraliqda xabar darhol ketadi", past.status === 200 && (await api(admin, 'GET', '/api/messages/quiet')).json.quietNow === false);
  await api(admin, 'PUT', '/api/messages/quiet', { from: '', to: '' });

  // ---------- Qayta urinish ----------
  const mkLog = (extra) => prisma.messageLog.create({ data: { centerId: cid, channel: 'SMS', kind: 'AUTO', event: 'PAYMENT', recipientType: 'STUDENT', userId: student.id, studentId: student.id, recipientName: 'T', phone: '998901112233', text: 'Sinov', parts: 1, status: 'FAILED', error: 'Provayder xatosi', ...extra } });
  const f1 = await mkLog({}), f2 = await mkLog({ error: "Telefon raqami yo'q", phone: null }), f3 = await mkLog({ attempts: 3 });
  const fl = (await api(admin, 'GET', '/api/messages/logs?status=FAILED')).json;
  const row = (id) => (fl.rows ?? []).find((r) => r.id === id);
  check("xato xabarlar ro'yxati: qayta urinish mumkinligi belgilanadi", row(f1.id)?.retryable === true && row(f2.id)?.retryable === false && row(f3.id)?.retryable === false, JSON.stringify([row(f1.id)?.retryable, row(f2.id)?.retryable, row(f3.id)?.retryable]));
  check("o'quvchi qayta yubora olmaydi", (await api(student, 'POST', '/api/messages/retry', { ids: [f1.id] })).status === 403);
  check("boshqa markaz admini qayta yubora olmaydi", (await api(adminB, 'POST', '/api/messages/retry', { ids: [f1.id] })).json.retried === 0 && (await prisma.messageLog.findUnique({ where: { id: f1.id } })).status === 'FAILED');
  const par = await Promise.all([1, 2, 3].map(() => api(admin, 'POST', '/api/messages/retry', { ids: [f1.id] })));
  check('3 parallel qayta urinish: faqat bittasi yuboradi', par.reduce((s, r) => s + (r.json.retried ?? 0), 0) === 1, JSON.stringify(par.map((r) => r.json)));
  const f1After = await prisma.messageLog.findUnique({ where: { id: f1.id } });
  check("qayta yuborildi: sinov rejimi, urinish 1, xato tozalandi", f1After.status === 'DRY_RUN' && f1After.attempts === 1 && f1After.error !== 'Provayder xatosi', JSON.stringify([f1After.status, f1After.attempts]));
  const all = await api(admin, 'POST', '/api/messages/retry', {});
  check("hammasini qayta yuborish: foydasizlari (telefon yo'q, chegara) tegilmaydi", all.status === 200 && (await prisma.messageLog.findUnique({ where: { id: f2.id } })).status === 'FAILED' && (await prisma.messageLog.findUnique({ where: { id: f3.id } })).status === 'FAILED' && (await prisma.messageLog.findUnique({ where: { id: f3.id } })).attempts === 3);

  // ---------- Xavfsizlik / izolyatsiya ----------
  const sentReal = await prisma.messageLog.count({ where: { centerId: cid, status: 'SENT' } });
  check("sinov jarayonida haqiqiy yuborilgan (SENT) xabar yo'q", sentReal === 0, String(sentReal));
  const pvB = await api(adminB, 'POST', '/api/messages/preview', { event: 'SUBSCRIPTION_EXPIRY', daysBefore: 3 });
  check("boshqa markaz taxmini bizning guruhimizni sanamaydi", pvB.json.estimate?.candidates === 0, JSON.stringify(pvB.json.estimate));
  check("boshqa markaz xabarlari ro'yxatida bizniki yo'q", ((await api(adminB, 'GET', '/api/messages/logs')).json.rows ?? []).length === 0);
  void stuB;
} finally {
  await cleanup();
  await prisma.$disconnect();
}

const failed = results.filter((r) => !r.ok);
console.log(`\nNatija: ${results.length - failed.length}/${results.length} o'tdi`);
if (failed.length) {
  console.log('Muvaffaqiyatsiz:\n' + failed.map((f) => ' - ' + f.name).join('\n'));
  process.exit(1);
}
