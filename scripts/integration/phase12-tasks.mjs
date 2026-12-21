/**
 * Integratsiya tekshiruvi (HTTP): 12-bosqich — xodim vazifalari (Kanban).
 *
 * Qamrov: 401/403/404/400; o'quvchi/ota-ona yopiq; ko'rinish (rahbar hammasini, boshqa xodim faqat o'zinikini);
 * boshqaga tayinlash huquqi; markazlararo izolyatsiya (mas'ul/guruh/o'quvchi/lid); holat o'tishlari va tarix;
 * izoh va fayl (yuklash/yuklab olish/o'chirish, markaz izolyatsiyasi); takrorlanuvchi vazifa (dublikatsiz);
 * kechikkan vazifa; cron eslatma (himoya, bot bo'lmasa belgilanmaydi); KPI integratsiyasi.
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

const today = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
const mkCenter = async (tag) => {
  const center = await prisma.center.create({ data: { name: `ITEST12 ${tag} ${rand}`, slug: `itest12-${tag}-${rand}` } });
  const branch = await prisma.branch.create({ data: { centerId: center.id, name: 'Asosiy', isMain: true } });
  const mkUser = (role, n, extra = {}) =>
    prisma.user.create({ data: { centerId: center.id, branchId: branch.id, fullName: `${role} ${tag} ${n} ${rand}`, email: `${role.toLowerCase()}${n}.${tag}.${rand}@itest12.local`, role, ...extra } });
  return { center, branch, mkUser };
};
const A = await mkCenter('a');
const B = await mkCenter('b');
const cid = A.center.id;
const admin = await A.mkUser('ADMIN', 1);
const reception = await A.mkUser('RECEPTION', 1);
const teacher = await A.mkUser('TEACHER', 1);
const marketer = await A.mkUser('MARKETER', 1);
const student = await A.mkUser('STUDENT', 1, { studentCode: `T${rand}` });
const parent = await A.mkUser('PARENT', 1);
const studentB = await B.mkUser('STUDENT', 1);
const adminB = await B.mkUser('ADMIN', 1);

async function cleanup() {
  try {
    await prisma.center.deleteMany({ where: { id: { in: [A.center.id, B.center.id] } } });
  } catch (e) {
    console.log(`(tozalash o'tkazib yuborildi: ${String(e.message).split('\n').pop()})`);
  }
}

const course = await prisma.course.create({ data: { centerId: cid, name: 'IELTS', monthlyFee: 1 } });
const courseB = await prisma.course.create({ data: { centerId: B.center.id, name: 'X', monthlyFee: 1 } });
const group = await prisma.group.create({ data: { centerId: cid, branchId: A.branch.id, courseId: course.id, name: `G ${rand}`, teacherId: teacher.id, daysOfWeek: '1,3,5', startTime: '10:00', endTime: '11:00', isActive: true } });
const groupB = await prisma.group.create({ data: { centerId: B.center.id, branchId: B.branch.id, courseId: courseB.id, teacherId: adminB.id, name: `GB ${rand}`, daysOfWeek: '1,3,5', startTime: '10:00', endTime: '11:00', isActive: true } });
const lead = await prisma.lead.create({ data: { centerId: cid, fullName: `Lid ${rand}`, phone: '+998900000001' } });
const leadB = await prisma.lead.create({ data: { centerId: B.center.id, fullName: `LidB ${rand}`, phone: '+998900000002' } });
const day = (n) => new Date(Date.now() + 5 * 3600 * 1000 + n * 86400000).toISOString().slice(0, 10);

try {
  // ---------- Kirish va huquq ----------
  check('anonim: 401', (await api(null, 'GET', '/api/staff-tasks')).status === 401);
  check("o'quvchi: 403", (await api(student, 'GET', '/api/staff-tasks')).status === 403);
  check('ota-ona: 403', (await api(parent, 'POST', '/api/staff-tasks', { title: 'x' })).status === 403);
  check("nom yo'q: 400", (await api(admin, 'POST', '/api/staff-tasks', { title: ' ' })).status === 400);
  check("noto'g'ri sana: 400", (await api(admin, 'POST', '/api/staff-tasks', { title: 'x', dueDate: '2026-13-40' })).status === 400);
  check("noto'g'ri ustuvorlik: 400", (await api(admin, 'POST', '/api/staff-tasks', { title: 'x', priority: 'ZZ' })).status === 400);
  check('takrorlanuvchi muddatsiz: 400', (await api(admin, 'POST', '/api/staff-tasks', { title: 'x', recurrence: 'DAILY' })).status === 400);

  // ---------- Yaratish ----------
  const t1 = await api(admin, 'POST', '/api/staff-tasks', { title: 'Hisobot tayyorlash', assigneeId: reception.id, priority: 'HIGH', dueDate: day(2), participantIds: [marketer.id], groupId: group.id, leadId: lead.id });
  check('admin: reception ga tayinladi (201)', t1.status === 201 && !!t1.json.id, JSON.stringify(t1.json));
  const T1 = t1.json.id;
  const own = await api(reception, 'POST', '/api/staff-tasks', { title: "O'z vazifam", dueDate: day(1) });
  check("reception: o'ziga vazifa yarata oladi", own.status === 201);
  const OWN = own.json.id;
  check('reception: boshqaga tayinlay olmaydi (403)', (await api(reception, 'POST', '/api/staff-tasks', { title: 'x', assigneeId: marketer.id })).status === 403);
  check("markaz tashqarisidagi mas'ul: 400", (await api(admin, 'POST', '/api/staff-tasks', { title: 'x', assigneeId: adminB.id })).status === 400);
  check("o'quvchi mas'ul bo'la olmaydi: 400", (await api(admin, 'POST', '/api/staff-tasks', { title: 'x', assigneeId: student.id })).status === 400);
  check('boshqa markaz guruhi: 400', (await api(admin, 'POST', '/api/staff-tasks', { title: 'x', groupId: groupB.id })).status === 400);
  check('boshqa markaz lidi: 400', (await api(admin, 'POST', '/api/staff-tasks', { title: 'x', leadId: leadB.id })).status === 400);
  check("boshqa markaz o'quvchisi: 400", (await api(admin, 'POST', '/api/staff-tasks', { title: 'x', studentId: studentB.id })).status === 400);
  check("o'z markaz o'quvchisi (qarzdor) bilan bog'lash: 201", (await api(admin, 'POST', '/api/staff-tasks', { title: "Qarzdorga qo'ng'iroq", studentId: student.id, assigneeId: reception.id })).status === 201);

  // ---------- Ko'rinish ----------
  const adminList = await api(admin, 'GET', '/api/staff-tasks');
  check("rahbar: hamma vazifani ko'radi", adminList.status === 200 && adminList.json.tasks.length >= 3 && adminList.json.manage === true, JSON.stringify(adminList.json).slice(0, 200));
  const recList = await api(reception, 'GET', '/api/staff-tasks');
  check("reception: o'zinikini ko'radi", recList.json.tasks.some((t) => t.id === T1) && recList.json.tasks.some((t) => t.id === OWN));
  const mkList = await api(marketer, 'GET', '/api/staff-tasks');
  check("ishtirokchi (marketer): T1 ni ko'radi, OWN ni yo'q", mkList.json.tasks.some((t) => t.id === T1) && !mkList.json.tasks.some((t) => t.id === OWN));
  const tcList = await api(teacher, 'GET', '/api/staff-tasks');
  check("aloqasiz o'qituvchi: bo'sh", tcList.status === 200 && tcList.json.tasks.length === 0);
  check('aloqasiz xodim T1 detalga 404', (await api(teacher, 'GET', `/api/staff-tasks/${T1}`)).status === 404);
  check('boshqa markaz admini T1 ga 404', (await api(adminB, 'GET', `/api/staff-tasks/${T1}`)).status === 404);
  check("boshqa markaz ro'yxatida yo'q", (await api(adminB, 'GET', '/api/staff-tasks')).json.tasks.length === 0);
  check('filtr: assigneeId (rahbar)', (await api(admin, 'GET', `/api/staff-tasks?assigneeId=${reception.id}`)).json.tasks.every((t) => t.assignee.id === reception.id));
  const d1 = await api(admin, 'GET', `/api/staff-tasks/${T1}`);
  check("detal: ishtirokchi, bog'lanish, can", d1.status === 200 && d1.json.task.participants.length === 1 && d1.json.links.group?.id === group.id && d1.json.links.lead?.id === lead.id && d1.json.can.edit === true);
  check('detal: tarixda CREATED', d1.json.events.some((e) => e.type === 'CREATED'));

  // ---------- Holatlar ----------
  check("holat noto'g'ri: 400", (await api(reception, 'PATCH', `/api/staff-tasks/${T1}`, { status: 'ZZZ' })).status === 400);
  check("bo'sh PATCH: 400", (await api(reception, 'PATCH', `/api/staff-tasks/${T1}`, {})).status === 400);
  check("aloqasiz xodim holat o'zgartira olmaydi (404)", (await api(teacher, 'PATCH', `/api/staff-tasks/${T1}`, { status: 'DONE' })).status === 404);
  const st1 = await api(reception, 'PATCH', `/api/staff-tasks/${T1}`, { status: 'IN_PROGRESS' });
  check("mas'ul: jarayonga o'tkazdi", st1.status === 200 && st1.json.statusChanged === true);
  check("mas'ul maydonlarni tahrirlay olmaydi (yaratuvchi emas) 403", (await api(reception, 'PATCH', `/api/staff-tasks/${T1}`, { title: 'Boshqa' })).status === 403);
  const st2 = await api(marketer, 'PATCH', `/api/staff-tasks/${T1}`, { status: 'WAITING', note: 'Hujjat kutilmoqda' });
  check("ishtirokchi holatni o'zgartira oladi", st2.status === 200);
  check('bir xil holat: statusChanged=false', (await api(marketer, 'PATCH', `/api/staff-tasks/${T1}`, { status: 'WAITING' })).json.statusChanged === false);
  const edit = await api(admin, 'PATCH', `/api/staff-tasks/${T1}`, { priority: 'URGENT', description: 'Tafsilot', dueDate: day(3) });
  check('rahbar: maydonlarni tahrirladi', edit.status === 200 && edit.json.changed.includes('priority'));
  const re = await api(admin, 'PATCH', `/api/staff-tasks/${T1}`, { assigneeId: teacher.id });
  check('rahbar: qayta tayinladi', re.status === 200 && re.json.changed.includes('assigneeId'));
  check('qayta tayinlash: boshqa markaz xodimi 400', (await api(admin, 'PATCH', `/api/staff-tasks/${T1}`, { assigneeId: adminB.id })).status === 400);
  const done = await api(teacher, 'PATCH', `/api/staff-tasks/${T1}`, { status: 'DONE' });
  check('bajarildi', done.status === 200);
  const row = await prisma.staffTask.findUnique({ where: { id: T1 } });
  check('completedAt/By yozildi', !!row.completedAt && row.completedById === teacher.id);
  const reopen = await api(admin, 'PATCH', `/api/staff-tasks/${T1}`, { status: 'TODO' });
  const row2 = await prisma.staffTask.findUnique({ where: { id: T1 } });
  check('qayta ochish completedAt ni tozalaydi', reopen.status === 200 && row2.completedAt === null && row2.completedById === null);
  const evs = await prisma.staffTaskEvent.findMany({ where: { taskId: T1 }, orderBy: { createdAt: 'asc' } });
  check('tarix: CREATED, STATUS, ASSIGNED, REOPENED', ['CREATED', 'STATUS', 'ASSIGNED', 'REOPENED'].every((ty) => evs.some((e) => e.type === ty)), evs.map((e) => e.type).join(','));
  const par = await Promise.all([1, 2, 3].map(() => api(admin, 'PATCH', `/api/staff-tasks/${T1}`, { status: 'IN_PROGRESS' })));
  const changedCount = par.filter((p) => p.json.statusChanged).length;
  check('parallel bir xil holat: tarixga bitta yozuv', changedCount === 1 && (await prisma.staffTaskEvent.count({ where: { taskId: T1, toStatus: 'IN_PROGRESS', fromStatus: 'TODO' } })) === 2, `changed=${changedCount}`);

  // ---------- Izoh va fayl ----------
  check("izoh: bo'sh 400", (await api(admin, 'POST', `/api/staff-tasks/${T1}/comments`, { body: ' ' })).status === 400);
  check("izoh qo'shildi", (await api(teacher, 'POST', `/api/staff-tasks/${T1}/comments`, { body: 'Boshladim' })).status === 201);
  check("boshqa markaz izoh qo'sha olmaydi 404", (await api(adminB, 'POST', `/api/staff-tasks/${T1}/comments`, { body: 'x' })).status === 404);
  const fd = new FormData();
  fd.set('file', new File(['salom fayl'], 'hujjat.txt', { type: 'text/plain' }));
  const up = await raw(teacher, 'POST', `/api/staff-tasks/${T1}/attachments`, fd, true);
  const upJson = await up.json();
  check('fayl yuklandi', up.status === 201 && !!upJson.id, JSON.stringify(upJson));
  const dl = await raw(teacher, 'GET', `/api/staff-tasks/${T1}/attachments/${upJson.id}`);
  check('fayl yuklab olindi (mazmun mos)', dl.status === 200 && (await dl.text()) === 'salom fayl' && /attachment/.test(dl.headers.get('content-disposition') || ''));
  check('boshqa markaz faylga 404', (await raw(adminB, 'GET', `/api/staff-tasks/${T1}/attachments/${upJson.id}`)).status === 404);
  const big = new FormData();
  big.set('file', new File([new Uint8Array(5 * 1024 * 1024 + 10)], 'katta.bin'));
  check('katta fayl: 400', (await raw(teacher, 'POST', `/api/staff-tasks/${T1}/attachments`, big, true)).status === 400);
  check("fayl yo'q: 400", (await raw(teacher, 'POST', `/api/staff-tasks/${T1}/attachments`, new FormData(), true)).status === 400);
  const d2 = await api(admin, 'GET', `/api/staff-tasks/${T1}`);
  check("detal: izoh va fayl ro'yxatda", d2.json.comments.length === 1 && d2.json.attachments.length === 1);
  check("fayl o'chirildi (yuklagan)", (await api(teacher, 'DELETE', `/api/staff-tasks/${T1}/attachments/${upJson.id}`)).status === 200 && (await prisma.storedFile.count({ where: { centerId: cid } })) === 0);

  // ---------- Takrorlanuvchi ----------
  const rec = await api(admin, 'POST', '/api/staff-tasks', { title: "Haftalik yig'ilish", assigneeId: reception.id, dueDate: day(-3), recurrence: 'WEEKLY' });
  const R1 = rec.json.id;
  const rd = await Promise.all([1, 2].map(() => api(reception, 'PATCH', `/api/staff-tasks/${R1}`, { status: 'DONE' })));
  const children = await prisma.staffTask.findMany({ where: { parentTaskId: R1 } });
  check('takrorlanuvchi: bitta keyingi nusxa (dublikatsiz)', children.length === 1 && rd.some((x) => x.status === 200), `n=${children.length}`);
  check('keyingi muddat bugundan keyin', children[0] && children[0].dueDate > day(0) && children[0].status === 'TODO' && children[0].assigneeId === reception.id, JSON.stringify(children[0]));
  const rr = await api(reception, 'PATCH', `/api/staff-tasks/${R1}`, { status: 'TODO' });
  await api(reception, 'PATCH', `/api/staff-tasks/${R1}`, { status: 'DONE' });
  check('qayta ochib yopish ikkinchi nusxa yaratmaydi', rr.status === 200 && (await prisma.staffTask.count({ where: { parentTaskId: R1 } })) === 1);
  const end = await api(admin, 'POST', '/api/staff-tasks', { title: 'Tugaydigan takror', assigneeId: reception.id, dueDate: day(0), recurrence: 'DAILY', recurrenceEnd: day(0) });
  await api(reception, 'PATCH', `/api/staff-tasks/${end.json.id}`, { status: 'DONE' });
  check('takror tugash sanasidan keyin yaratilmaydi', (await prisma.staffTask.count({ where: { parentTaskId: end.json.id } })) === 0);

  // ---------- Kechikkan, meta, bekor qilish ----------
  const late = await api(admin, 'POST', '/api/staff-tasks', { title: 'Kechikkan', assigneeId: reception.id, dueDate: day(-2) });
  const lateList = await api(reception, 'GET', '/api/staff-tasks');
  check('kechikkan vazifa overdue=true', lateList.json.tasks.find((t) => t.id === late.json.id)?.overdue === true);
  await api(reception, 'PATCH', `/api/staff-tasks/${late.json.id}`, { status: 'CANCELLED' });
  check('bekor qilingan overdue emas', (await api(reception, 'GET', '/api/staff-tasks')).json.tasks.find((t) => t.id === late.json.id)?.overdue === false);
  const meta = await api(admin, 'GET', `/api/staff-tasks/meta?q=${encodeURIComponent('Lid')}`);
  check('meta: rahbar xodimlar+guruhlar+lid qidiruvi', meta.status === 200 && meta.json.staff.length >= 4 && meta.json.groups.some((g) => g.id === group.id) && meta.json.leads.some((l) => l.id === lead.id) && !meta.json.leads.some((l) => l.id === leadB.id));
  const meta2 = await api(reception, 'GET', '/api/staff-tasks/meta');
  check("meta: oddiy xodim faqat o'zini ko'radi", meta2.json.staff.length === 1 && meta2.json.staff[0].id === reception.id);
  check("meta: o'quvchi 403", (await api(student, 'GET', '/api/staff-tasks/meta')).status === 403);

  // ---------- Cron eslatma ----------
  check('cron: secretsiz 401', (await fetch(`${BASE}/api/cron/tasks`)).status === 401);
  const cr = await fetch(`${BASE}/api/cron/tasks`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET || 'itest-cron'}` } });
  const crj = await cr.json().catch(() => ({}));
  check('cron: ishladi', cr.status === 200 && typeof crj.checked === 'number', JSON.stringify(crj));
  const rem = await prisma.staffTask.findMany({ where: { centerId: cid, dueDate: { lte: day(1) }, status: { notIn: ['DONE', 'CANCELLED'] } }, select: { lastReminderOn: true } });
  check("cron: bot yo'q bo'lsa eslatma belgilanmaydi", crj.sent > 0 || rem.every((r) => r.lastReminderOn === null), JSON.stringify({ crj, rem }));

  // ---------- KPI integratsiyasi ----------
  const kpi = await api(admin, 'GET', '/api/kpi');
  const me = kpi.json.items?.find((i) => i.userId === reception.id);
  check("KPI: vazifa ko'rsatkichi qo'shildi", kpi.status === 200 && me && me.tasks && me.tasks.done >= 1 && /Vazifalar:/.test(me.autoSummary), JSON.stringify(me));
  const kpiR = await api(reception, 'GET', '/api/kpi');
  check("KPI: oddiy xodim faqat o'zini ko'radi", kpiR.json.items?.length === 1);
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
