/**
 * Integratsiya tekshiruvi (HTTP): 18-bosqich — xabar avtomatizatsiyasi.
 *
 * Qamrov: yangi hodisalar (ro'yxatdan o'tish, kechikish, uy vazifasi, jadval o'zgarishi, sinov darsi eslatmasi,
 * yaqinlashayotgan to'lov, guruh tugashi); qoida tekshiruvi; ko'rib chiqish va SMS qismlari; taxminiy son; takror yubormaslik
 * (cron ikki marta); jim soatlar (navbat → tugagach yuborish); qayta urinish (urinishlar chegarasi, foydasiz xatolar, parallel);
 * ruxsatlar va markazlararo izolyatsiya; imtihon natijasi, ko'chirilgan sinov darsi, eskirgan navbat, bekor qilingan jadval o'zgarishi.
 * HAQIQIY XABAR YUBORILMAYDI: SMS kalitlari yo'q (sinov rejimi), Telegram so'rovlari mahalliy soxta serverga boradi.
 * Talab: Next serveri TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME, TELEGRAM_API_BASE=http://127.0.0.1:3998 bilan ishga tushirilgan.
 *
 * XAVFSIZLIK: faqat ajratilgan TEST bazada ishlaydi (`exxo_upgrade`, `*_test`, `*_itest`). Ulanish satri chop etilmaydi.
 */
import http from 'node:http';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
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
const sealSecret = (plain) => {
  const key = createHash('sha256').update(`lxcrm-box::${process.env.ENCRYPTION_KEY || process.env.DATABASE_URL}`).digest();
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
};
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



// Soxta Telegram: chat_id "fail-..." bo'lsa xato qaytaradi
const tgCalls = [];
const mock = http.createServer((req, res) => {
  let b = '';
  req.on('data', (c) => (b += c));
  req.on('end', () => {
    let body;
    if (req.headers['content-type']?.startsWith('multipart/')) {
      body = { method: req.url.split('/').pop(), chat_id: /name="chat_id"\r\n\r\n([^\r]*)/.exec(b)?.[1] ?? '', raw: b };
    } else body = JSON.parse(b || '{}');
    tgCalls.push(body);
    res.setHeader('content-type', 'application/json');
    res.end(String(body.chat_id).startsWith('fail') ? '{"ok":false,"description":"Forbidden: bot was blocked by the user"}' : '{"ok":true,"result":true}');
  });
}).listen(3998, '127.0.0.1');

const CRON = process.env.CRON_SECRET || '';
const mkCenter = async (tag) => {
  const center = await prisma.center.create({ data: { name: `ITEST ${tag} ${rand}`, slug: `itest-${tag}-${rand}` } });
  const branch = await prisma.branch.create({ data: { centerId: center.id, name: 'Asosiy', isMain: true } });
  const mkUser = (role, n, extra = {}) =>
    prisma.user.create({ data: { centerId: center.id, branchId: branch.id, fullName: `${role} ${tag} ${n} ${rand}`, email: `${role.toLowerCase()}${n}.${tag}.${rand}@itest.local`, role, ...extra } });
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
  check("jadval o'zgarishi xabari", scLogs.length === 1 && scLogs[0].text.includes(futureLesson.split('-').reverse().join('.')), JSON.stringify(scLogs.map((l) => l.text)));

  // ---------- Kunlik hodisalar ----------
  await putRule(admin, 'SUBSCRIPTION_EXPIRY', { daysBefore: 3 });
  await putRule(admin, 'UPCOMING_PAYMENT', { daysOfMonth: String(Number(TODAY.slice(8))) });
  await putRule(admin, 'TRIAL_REMINDER', { daysBefore: 1, toStudent: true });
  const lead = await prisma.lead.create({ data: { centerId: cid, fullName: `Lid ${rand}`, phone: phone() } });
  const tomorrow = addDays(TODAY, 1);
  await prisma.trialLesson.create({ data: { centerId: cid, leadId: lead.id, groupId: group.id, courseName: 'Ingliz', scheduledAt: new Date(`${tomorrow}T15:00:00+05:00`), status: 'SCHEDULED' } });
  const upcomingEst = await api(admin, 'POST', '/api/messages/preview', { event: 'UPCOMING_PAYMENT', daysOfMonth: String(Number(TODAY.slice(8))) });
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

  // ---------- Imtihon natijasi ----------
  const logsOf = (studentId, event) => prisma.messageLog.findMany({ where: { centerId: cid, studentId, event }, orderBy: { createdAt: 'asc' } });
  const mkExam = async (tag, telegramId, extra = {}) => {
    const s = await A.mkUser('STUDENT', tag, extra.phone ? { phone: extra.phone, telegramId } : { telegramId });
    const exam = await prisma.scoredExam.create({ data: { centerId: cid, title: `Imtihon ${tag}`, examDate: TODAY, criteria: { create: [{ name: 'Test', maxPoints: 100 }] } }, include: { criteria: true } });
    const setScore = (v) => prisma.scoredExamResult.upsert({ where: { examId_studentId: { examId: exam.id, studentId: s.id } }, create: { examId: exam.id, studentId: s.id, scores: { [exam.criteria[0].id]: v } }, update: { scores: { [exam.criteria[0].id]: v } } });
    await setScore(60);
    const notify = async (body = {}) => (await api(admin, 'POST', `/api/scored-exams/${exam.id}/notify`, body)).json;
    const marked = async () => !!(await prisma.scoredExamResult.findFirst({ where: { examId: exam.id } })).notifiedAt;
    return { s, exam, setScore, notify, marked };
  };
  const callsTo = (chatId) => tgCalls.filter((c) => String(c.chat_id) === chatId);
  await putRule(admin, 'EXAM_RESULT', { sendSms: false, sendTelegram: true });

  const e1 = await mkExam(11, null);
  const r1 = await e1.notify();
  check("natija: Telegram yo'q → yuborildi 0, aloqasiz 1, belgilanmaydi", r1.sent === 0 && r1.noChannel === 1 && !(await e1.marked()), JSON.stringify(r1));

  const e2 = await mkExam(12, `ok-${rand}`);
  const r2 = await e2.notify();
  check('natija: Telegram bor → 1 ta yuborildi va belgilandi', r2.sent === 1 && r2.noChannel === 0 && (await e2.marked()) && callsTo(`ok-${rand}`).length === 1, JSON.stringify(r2));
  await e2.setScore(90);
  const r2b = await e2.notify({ force: true });
  check('natija: ball o\'zgargach majburiy qayta yuborish yangi natijani yuboradi', r2b.sent === 1 && callsTo(`ok-${rand}`).length === 2 && callsTo(`ok-${rand}`)[1].text.includes('90%'), JSON.stringify([r2b, callsTo(`ok-${rand}`).map((c) => c.text)]));

  const e3 = await mkExam(13, `par-${rand}`);
  await Promise.all([e3.notify(), e3.notify(), e3.notify()]);
  check('natija: parallel bosishda bitta xabar', callsTo(`par-${rand}`).length === 1 && (await logsOf(e3.s.id, 'EXAM_RESULT')).length === 1, callsTo(`par-${rand}`).length);

  const e4 = await mkExam(14, `fail-${rand}`);
  const r4 = await e4.notify();
  check('natija: yetkazilmasa yuborildi 0, xato 1, belgilanmaydi', r4.sent === 0 && r4.failed === 1 && r4.noChannel === 0 && !(await e4.marked()), JSON.stringify(r4));
  await prisma.user.update({ where: { id: e4.s.id }, data: { telegramId: `fixed-${rand}` } });
  const r4b = await e4.notify();
  check('natija: xatodan keyin qayta bosilsa yuboriladi', r4b.sent === 1 && (await e4.marked()) && callsTo(`fixed-${rand}`).length === 1, JSON.stringify(r4b));

  await putRule(admin, 'EXAM_RESULT', { sendSms: true, sendTelegram: false });
  const e5 = await mkExam(15, null, { phone: phone() });
  const r5 = await e5.notify();
  check("natija: SMS qoidasi, Telegram yo'q → yuborildi 1, belgilandi", r5.sent === 1 && r5.noChannel === 0 && (await e5.marked()) && (await logsOf(e5.s.id, 'EXAM_RESULT'))[0]?.status === 'DRY_RUN', JSON.stringify(r5));
  const e6 = await mkExam(16, `both-${rand}`, { phone: phone() });
  const r6 = await e6.notify();
  check("natija: SMS qoidasi + eski Telegram → o'quvchi bir marta sanaladi", r6.sent === 1 && callsTo(`both-${rand}`).length === 1 && (await logsOf(e6.s.id, 'EXAM_RESULT')).length === 1 && (await e6.marked()), JSON.stringify(r6));

  // ---------- Ko'chirilgan sinov darsi ----------
  const at = (hhmm, day = tomorrow) => new Date(`${day}T${hhmm}:00+05:00`);
  const mkTrial = async (hhmm, extra = {}) => {
    const l = await prisma.lead.create({ data: { centerId: cid, fullName: `Lid ${hhmm} ${rand}`, phone: phone() } });
    return prisma.trialLesson.create({ data: { centerId: cid, leadId: l.id, scheduledAt: at(hhmm), status: 'SCHEDULED', ...extra } });
  };
  const reminders = (t) => prisma.messageLog.findMany({ where: { centerId: cid, event: 'TRIAL_REMINDER', dedupeKey: { contains: `trial:${t.id}` } }, orderBy: { createdAt: 'asc' } });
  const move = (t, hhmm) => api(admin, 'PATCH', `/api/trials/${t.id}`, { action: 'update', scheduledAt: at(hhmm).toISOString() });
  const moved = await mkTrial('15:00');
  const linked = await mkTrial('15:30', { studentId: e5.s.id });
  await cron();
  check('sinov eslatmasi (lid va bog\'langan o\'quvchi)', (await reminders(moved)).length === 1 && (await reminders(linked)).length === 1);
  const mv = await move(moved, '18:00');
  await move(linked, '19:00');
  await sleep(1500);
  const movedLogs = await reminders(moved);
  check("eslatmadan keyin ko'chirilsa yangi vaqt darhol ketadi (lid)", mv.status === 200 && movedLogs.length === 2 && movedLogs[1].text.includes('18:00'), JSON.stringify([mv.status, movedLogs.map((l) => l.text)]));
  const linkedLogs = await reminders(linked);
  check("ko'chirilgan sinov: bog'langan o'quvchiga ham", linkedLogs.length === 2 && linkedLogs[1].userId === e5.s.id && linkedLogs[1].text.includes('19:00'), JSON.stringify(linkedLogs.map((l) => l.text)));
  await move(moved, '15:00');
  await sleep(1500);
  const back = await reminders(moved);
  check('avvalgi vaqtga qaytarilsa yana xabar ketadi', back.length === 3 && back[2].text.includes('15:00'), JSON.stringify(back.map((l) => l.text)));
  await cron();
  check('cron ko\'chirilgan sinovni takrorlamaydi', (await reminders(moved)).length === 3);
  await prisma.trialLesson.update({ where: { id: moved.id }, data: { scheduledAt: at('20:00') } });
  await cron();
  check('cron: yangi vaqtli sinovga yangi eslatma', (await reminders(moved)).length === 4);
  const legacy = await prisma.lead.create({ data: { centerId: cid, fullName: `Eski yo'l ${rand}`, phone: phone(), trialAt: at('12:00') } });
  const legacyTrial = await prisma.trialLesson.create({ data: { centerId: cid, leadId: legacy.id, scheduledAt: at('12:00'), status: 'SCHEDULED' } });
  await cron();
  await api(admin, 'PATCH', '/api/leads', { id: legacy.id, trialAt: at('13:00').toISOString() });
  await sleep(1500);
  const legacyLogs = await reminders(legacyTrial);
  check("lid oynasidan ko'chirilsa ham yangi vaqt ketadi", legacyLogs.length === 2 && legacyLogs[1].text.includes('13:00'), JSON.stringify(legacyLogs.map((l) => l.text)));

  const quietNowRange = { from: hm(new Date(Date.now() - 3600e3)), to: hm(new Date(Date.now() + 3600e3)) };
  await api(admin, 'PUT', '/api/messages/quiet', quietNowRange);
  const qMoved = await mkTrial('09:00');
  const qCancelled = await mkTrial('09:30');
  await cron();
  await move(qMoved, '11:00');
  await api(admin, 'PATCH', `/api/trials/${qCancelled.id}`, { action: 'cancel' });
  await sleep(1500);
  await api(admin, 'PUT', '/api/messages/quiet', { from: '', to: '' });
  const qm = await reminders(qMoved);
  check('navbatdagi eski vaqtli eslatma yuborilmaydi', qm.length === 2 && qm[0].status === 'SKIPPED' && qm[1].status === 'DRY_RUN' && qm[1].text.includes('11:00'), JSON.stringify(qm.map((l) => [l.status, l.text])));
  const qc = await reminders(qCancelled);
  check('bekor qilingan sinovning navbatdagi eslatmasi yuborilmaydi', qc.length === 1 && qc[0].status === 'SKIPPED', JSON.stringify(qc.map((l) => l.status)));

  // ---------- Navbat ----------
  const mkQueued = (centerId, ageDays = 0) => prisma.messageLog.create({ data: { centerId, channel: 'SMS', kind: 'AUTO', event: 'PAYMENT', recipientType: 'STUDENT', recipientName: 'N', phone: '998901112233', text: 'Navbat', parts: 1, status: 'QUEUED', createdAt: new Date(Date.now() - ageDays * 86400000) } });
  const statusOf = async (row) => (await prisma.messageLog.findUnique({ where: { id: row.id } })).status;
  const stale = await mkQueued(B.center.id, 4);
  const fresh = await mkQueued(B.center.id);
  await fetch(`${BASE}/api/cron/tasks`, { method: 'POST', headers: { authorization: `Bearer ${CRON}` } });
  const staleRow = await prisma.messageLog.findUnique({ where: { id: stale.id } });
  check('vazifalar croni navbatni yuboradi (kunlik qoidasi yo\'q markaz)', (await statusOf(fresh)) === 'DRY_RUN', await statusOf(fresh));
  check("3 kundan eski navbat yuborilmaydi, sababi yoziladi", staleRow.status === 'SKIPPED' && /3 kun/.test(staleRow.error ?? ''), JSON.stringify([staleRow.status, staleRow.error]));
  const stale2 = await mkQueued(B.center.id, 5);
  await cron();
  check('xabar croni faqat eski navbati bor markazni ham oladi', (await statusOf(stale2)) === 'SKIPPED', await statusOf(stale2));
  const lib = await mkQueued(B.center.id);
  await fetch(`${BASE}/api/cron/library`, { method: 'POST', headers: { authorization: `Bearer ${CRON}` } });
  check('kutubxona croni navbatni yuboradi', (await statusOf(lib)) === 'DRY_RUN', await statusOf(lib));
  const onPage = await mkQueued(cid);
  await api(admin, 'GET', '/api/messages/quiet');
  await sleep(1000);
  check('xabarlar sahifasi ochilganda navbat yuboriladi', (await statusOf(onPage)) === 'DRY_RUN', await statusOf(onPage));
  const onEvent = await mkQueued(cid);
  await api(admin, 'POST', '/api/attendance', { groupId: group.id, lessonDate: addDays(lessonDay, -7), records: [{ studentId: student.id, status: 'LATE' }] });
  await sleep(1500);
  check('avtomatik qoida ishlaganda (davomat) navbat yuboriladi', (await statusOf(onEvent)) === 'DRY_RUN', await statusOf(onEvent));

  // ---------- Yaqinlashayotgan to'lov kunlari ----------
  const emptyDays = await putRule(admin, 'UPCOMING_PAYMENT', { daysOfMonth: '' });
  check("UPCOMING_PAYMENT kunlari bo'sh → 400", emptyDays.status === 400 && !!emptyDays.json.error, JSON.stringify(emptyDays.json));
  const emptyEst = await api(admin, 'POST', '/api/messages/preview', { event: 'UPCOMING_PAYMENT', daysOfMonth: '' });
  check("bo'sh kunlarda nomzod yo'q", emptyEst.json.estimate?.candidates === 0, JSON.stringify(emptyEst.json.estimate));

  // ---------- Jadval o'zgarishini olib tashlash ----------
  const changes = () => prisma.messageLog.findMany({ where: { centerId: cid, event: 'SCHEDULE_CHANGE', studentId: student.id }, orderBy: { createdAt: 'asc' } });
  const del = await api(admin, 'DELETE', `/api/groups/${group.id}/exceptions?exceptionId=${exc.json.exception.id}`);
  await sleep(1500);
  const afterDel = await changes();
  check("o'zgarish olib tashlansa guruhga xabar (sana KK.OO.YYYY)", del.status === 200 && afterDel.length === 2 && afterDel[1].text.includes(futureLesson.split('-').reverse().join('.')) && afterDel[1].text.includes('odatdagi jadval'), JSON.stringify(afterDel.map((l) => l.text)));
  const oldExc = await prisma.lessonException.create({ data: { centerId: cid, groupId: group.id, date: addDays(TODAY, -5), type: 'CANCELLED' } });
  await api(admin, 'DELETE', `/api/groups/${group.id}/exceptions?exceptionId=${oldExc.id}`);
  await sleep(1000);
  check("o'tgan sanadagi o'zgarish olib tashlansa xabar yo'q", (await changes()).length === 2);
  const nextWeek = addDays(futureLesson, 7);
  await api(admin, 'PUT', '/api/messages/quiet', { from: '00:00', to: '23:59' });
  const quietExc = await api(admin, 'POST', `/api/groups/${group.id}/exceptions`, { type: 'CANCELLED', date: nextWeek, reason: 'Sinov' });
  await sleep(1000);
  const waiting = (await changes()).at(-1);
  await api(admin, 'DELETE', `/api/groups/${group.id}/exceptions?exceptionId=${quietExc.json.exception?.id}`);
  await sleep(1000);
  await api(admin, 'PUT', '/api/messages/quiet', { from: '', to: '' });
  const afterQuiet = await changes();
  check("navbatdagi o'zgarish olib tashlansa hech qanday xabar ketmaydi", waiting.status === 'QUEUED' && afterQuiet.length === 3 && afterQuiet[2].status === 'SKIPPED', JSON.stringify(afterQuiet.map((l) => l.status)));

  // ---------- Bekor qilingan sinovning xato bergan eslatmasi ----------
  const failedReminder = await prisma.messageLog.create({
    data: { centerId: cid, channel: 'SMS', kind: 'AUTO', event: 'TRIAL_REMINDER', recipientType: 'LEAD', recipientName: 'N', phone: '998901112233', text: 'Eslatma', parts: 1, status: 'FAILED', error: 'Tarmoq', dedupeKey: `${cid}:TRIAL_REMINDER:trial:${qCancelled.id}/1:lead:x:SMS` },
  });
  await cron();
  check('bekor qilingan sinovning xato eslatmasi qayta yuborilmaydi', (await statusOf(failedReminder)) === 'SKIPPED', await statusOf(failedReminder));

  // ---------- Markaz botining salomlashuvi ----------
  await prisma.center.update({ where: { id: B.center.id }, data: { telegramBotToken: sealSecret('222:CENTER-TEST-TOKEN'), telegramBotUsername: `salom_${rand}_bot`, telegramWebhookSecret: `s_${rand}` } });
  tgCalls.length = 0;
  await fetch(`${BASE}/api/telegram/webhook/${B.center.id}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': `s_${rand}` }, body: JSON.stringify({ update_id: 1, message: { message_id: 1, chat: { id: 555, type: 'private' }, from: { id: 555 }, text: '/start' } }) });
  const hello = tgCalls.find((c) => c.chat_id === 555)?.text ?? '';
  check('markaz boti salomida markaz nomi chiqadi', hello.includes(B.center.name) && !hello.includes('EXXO'), hello);

  // ---------- Buyruq ilovasi botga ham boradi ----------
  await prisma.user.update({ where: { id: teacher.id }, data: { telegramId: '7001' } });
  for (const [fileName, method] of [['rasm.png', 'sendPhoto'], ['hujjat.pdf', 'sendDocument']]) {
    tgCalls.length = 0;
    const form = new FormData();
    form.set('title', `Ilova ${fileName} ${rand}`);
    form.set('body', 'Matn');
    form.set('targetUserId', teacher.id);
    form.set('file', new Blob(['ILOVA-MAZMUNI']), fileName);
    const token = await new SignJWT({ userId: admin.id, role: admin.role, centerId: admin.centerId, sv: 0 }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('1h').sign(secret);
    const res = await fetch(`${BASE}/api/orders`, { method: 'POST', headers: { cookie: `crm_token=${token}` }, body: form });
    await sleep(1500);
    const sent = tgCalls.find((c) => c.method === method);
    check(`buyruq ilovasi botga boradi (${method})`, res.status === 201 && sent?.chat_id === '7001' && sent.raw.includes('ILOVA-MAZMUNI') && sent.raw.includes(fileName), JSON.stringify([res.status, tgCalls.map((c) => c.method ?? 'sendMessage')]));
  }

  // ---------- Platforma boti orqali ro'yxatdan o'tish ----------
  const platformSecret = createHash('sha256').update(`lxcrm-webhook::${process.env.TELEGRAM_BOT_TOKEN}`).digest('hex');
  const botSays = async (tgId, message) => {
    tgCalls.length = 0;
    await fetch(`${BASE}/api/telegram/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': platformSecret }, body: JSON.stringify({ update_id: 2, message: { message_id: 2, chat: { id: tgId, type: 'private' }, from: { id: tgId, first_name: 'Sinov' }, ...message } }) });
    return tgCalls.filter((c) => c.chat_id === tgId).map((c) => c.text).join(' | ');
  };
  const startRegister = async () => {
    const r = await fetch(`${BASE}/api/auth/telegram/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ purpose: 'register' }) });
    const j = await r.json();
    return { token: new URL(j.url).searchParams.get('start'), cookie: r.headers.get('set-cookie').split(';')[0] };
  };
  const newId = 8_000_000 + Math.floor(Math.random() * 900000);
  const newPhone = phone();
  const reg3 = await startRegister();
  await botSays(newId, { text: `/start ${reg3.token}` });
  await botSays(newId, { contact: { phone_number: newPhone, user_id: newId } });
  tgCalls.length = 0;
  const done = await (await fetch(`${BASE}/api/auth/telegram/status`, { headers: { cookie: reg3.cookie } })).json();
  await sleep(1000);
  const owner = await prisma.user.findFirst({ where: { phone: newPhone } });
  check("yangi odam platforma botida ro'yxatdan o'tadi va tasdiq xabari keladi", done.status === 'ok' && owner?.role === 'ADMIN' && tgCalls.some((c) => c.chat_id === String(newId) && /muvaffaqiyatli/.test(c.text)), JSON.stringify([done, tgCalls.map((c) => c.text)]));
  if (owner) await prisma.user.delete({ where: { id: owner.id } });
  await prisma.user.update({ where: { id: student.id }, data: { telegramId: String(newId + 1) } });
  const reg4 = await startRegister();
  const why = await botSays(newId + 1, { text: `/start ${reg4.token}` });
  check("o'quvchi ro'yxatdan o'tmoqchi bo'lsa sababi aytiladi", why.includes('allaqachon') && why.includes(A.center.name), why);

  // ---------- Umumiy qidiruv ----------
  const find = async (who, q) => (await api(who, 'GET', `/api/search?q=${encodeURIComponent(q)}`)).json.items ?? [];
  const own = await find(admin, student.fullName);
  check("qidiruv o'quvchini topadi", own.some((i) => i.href === `/dashboard/students/${student.id}`), JSON.stringify(own));
  check('qidiruv guruhni topadi', (await find(admin, group.name)).some((i) => i.href === `/dashboard/groups/${group.id}`));
  check("qidiruvda boshqa markaz o'quvchisi chiqmaydi", !(await find(admin, stuB.fullName)).some((i) => i.href.endsWith(stuB.id)));
  check('bitta harf bilan qidirilmaydi', (await find(admin, 'a')).length === 0);
  check('kirmagan foydalanuvchi qidira olmaydi', (await fetch(`${BASE}/api/search?q=test`)).status === 401);
} finally {
  mock.close();
  await cleanup();
  await prisma.$disconnect();
}

const failed = results.filter((r) => !r.ok);
console.log(`\nNatija: ${results.length - failed.length}/${results.length} o'tdi`);
if (failed.length) {
  console.log('Muvaffaqiyatsiz:\n' + failed.map((f) => ' - ' + f.name).join('\n'));
  process.exit(1);
}
