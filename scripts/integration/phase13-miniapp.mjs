/**
 * Integratsiya tekshiruvi (HTTP): 13-bosqich — Telegram Mini App.
 *
 * Qamrov: initData imzosi (soxta ID, eskirgan, imzosiz, boshqa bot tokeni); foydalanuvchi faqat tekshirilgan
 * Telegram ID bo'yicha va faqat shu markazda topiladi (boshqa markaz, ulanmagan, nofaol); sessiya cookie;
 * rolga mos modullar va faqat o'z ma'lumoti (balans/farzandlar/vazifalar); markaz brendingi (ochiq, maxfiy maydonsiz),
 * admin sozlamasi (huquq, validatsiya, modulni yashirish); bot menyu tugmasi (soxta Telegram serveri bilan).
 *
 * Talab: Next serveri TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME, APP_URL=https://..., TELEGRAM_API_BASE=http://127.0.0.1:3998 bilan ishga tushirilgan.
 * XAVFSIZLIK: faqat ajratilgan TEST bazada ishlaydi (`exxo_upgrade`, `*_test`, `*_itest`). Ulanish satri chop etilmaydi.
 */
import { PrismaClient } from '@prisma/client';
import { SignJWT } from 'jose';
import { createHash, createCipheriv, createHmac, randomBytes } from 'node:crypto';
import http from 'node:http';

const BASE = process.env.ITEST_BASE_URL || 'http://127.0.0.1:3999';
const dbUrl = process.env.DATABASE_URL || '';
const PLATFORM_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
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

const mkCenter = async (tag) => {
  const center = await prisma.center.create({ data: { name: `ITEST13 ${tag} ${rand}`, slug: `itest13-${tag}-${rand}` } });
  const branch = await prisma.branch.create({ data: { centerId: center.id, name: 'Asosiy', isMain: true } });
  const mkUser = (role, n, extra = {}) =>
    prisma.user.create({ data: { centerId: center.id, branchId: branch.id, fullName: `${role} ${tag} ${n} ${rand}`, email: `${role.toLowerCase()}${n}.${tag}.${rand}@itest13.local`, role, ...extra } });
  return { center, branch, mkUser };
};
const A = await mkCenter('a');
const B = await mkCenter('b');
const cid = A.center.id;
const admin = await A.mkUser('ADMIN', 1);
const adminB = await B.mkUser('ADMIN', 1);
const reception = await A.mkUser('RECEPTION', 1);
const teacher = await A.mkUser('TEACHER', 1);
const tgNum = () => String(7_000_000_000 + Math.floor(Math.random() * 1_000_000_000));
const tgStudent = tgNum(), tgParent = tgNum(), tgTeacher = tgNum(), tgInactive = tgNum(), tgB = tgNum();
const student = await A.mkUser('STUDENT', 1, { telegramId: tgStudent });
const parent = await A.mkUser('PARENT', 1, { telegramId: tgParent });
await A.mkUser('STUDENT', 2, { telegramId: tgInactive, isActive: false });
await prisma.user.update({ where: { id: teacher.id }, data: { telegramId: tgTeacher } });
await B.mkUser('STUDENT', 1, { telegramId: tgB });
await prisma.parentStudent.create({ data: { centerId: cid, parentId: parent.id, studentId: student.id } });

async function cleanup() {
  try {
    await prisma.center.deleteMany({ where: { id: { in: [A.center.id, B.center.id] } } });
  } catch (e) {
    console.log(`(tozalash o'tkazib yuborildi: ${String(e.message).split('\n').pop()})`);
  }
}


// ---- yordamchilar ----
const sign = (fields, token) => {
  const pairs = Object.entries(fields).map(([k, v]) => `${k}=${v}`).sort();
  const secretKey = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secretKey).update(pairs.join('\n')).digest('hex');
  const p = new URLSearchParams(fields);
  p.set('hash', hash);
  return p.toString();
};
const tgUser = (id) => JSON.stringify({ id: Number(id), first_name: 'Test' });
const now = () => Math.floor(Date.now() / 1000);
const initFor = (id, token = PLATFORM_TOKEN, authDate = now()) => sign({ auth_date: String(authDate), user: tgUser(id), query_id: 'AAH' }, token);
const sealSecret = (plain) => {
  const key = createHash('sha256').update(`lxcrm-box::${process.env.ENCRYPTION_KEY || process.env.DATABASE_URL}`).digest();
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
};
const post = (path, body) => fetch(`${BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const cookieOf = (res) => (res.headers.get('set-cookie') || '').split(';')[0];

// soxta Telegram serveri (faqat setChatMenuButton ni yozib oladi)
const tgCalls = [];
const mock = http.createServer((req, res) => {
  let b = '';
  req.on('data', (c) => (b += c));
  req.on('end', () => { tgCalls.push({ url: req.url, body: b }); res.setHeader('content-type', 'application/json'); res.end('{"ok":true,"result":true}'); });
}).listen(3998, '127.0.0.1');

const slugA = A.center.slug, slugB = B.center.slug;
try {
  check("platforma tokeni sozlangan (server env)", PLATFORM_TOKEN.length > 10, 'TELEGRAM_BOT_TOKEN yo\'q');

  // ---------- Brending (ochiq) ----------
  const br = await fetch(`${BASE}/api/miniapp/branding?markaz=${slugA}`);
  const brj = await br.json();
  check('brending: ochiq, markaz nomi bilan', br.status === 200 && brj.branding.appName === A.center.name && brj.branding.brandColor === '#2563eb', JSON.stringify(brj));
  check('brending: maxfiy maydon yo\'q', !('hiddenModules' in brj.branding) && !JSON.stringify(brj).includes(cid));
  check('brending: noma\'lum markaz 404', (await fetch(`${BASE}/api/miniapp/branding?markaz=yoq-${rand}`)).status === 404);
  check("brending: noto'g'ri slug 404", (await fetch(`${BASE}/api/miniapp/branding?markaz=${encodeURIComponent('../x')}`)).status === 404);

  // ---------- initData ----------
  check("auth: initData yo'q 401", (await post('/api/miniapp/auth', { markaz: slugA })).status === 401);
  check("auth: markaz yo'q 404", (await post('/api/miniapp/auth', { initData: initFor(tgStudent) })).status === 404);
  const forged = initFor(tgStudent).replace(encodeURIComponent(tgUser(tgStudent)), encodeURIComponent(tgUser(tgParent)));
  check("auth: soxta user ID (imzo mos emas) 401", forged !== initFor(tgStudent) && (await post('/api/miniapp/auth', { markaz: slugA, initData: forged })).status === 401);
  check('auth: boshqa bot tokeni bilan imzolangan 401', (await post('/api/miniapp/auth', { markaz: slugA, initData: initFor(tgStudent, '999:OTHER-TOKEN') })).status === 401);
  check('auth: eskirgan (2 kun) 401', (await post('/api/miniapp/auth', { markaz: slugA, initData: initFor(tgStudent, PLATFORM_TOKEN, now() - 2 * 86400) })).status === 401);
  check("auth: hashsiz 401", (await post('/api/miniapp/auth', { markaz: slugA, initData: `auth_date=${now()}&user=${encodeURIComponent(tgUser(tgStudent))}` })).status === 401);
  check("auth: ulanmagan Telegram 404", (await post('/api/miniapp/auth', { markaz: slugA, initData: initFor(tgNum()) })).status === 404);
  check("auth: boshqa markaz foydalanuvchisi bu markazda topilmaydi (404)", (await post('/api/miniapp/auth', { markaz: slugA, initData: initFor(tgB) })).status === 404);
  check('auth: nofaol foydalanuvchi 403', (await post('/api/miniapp/auth', { markaz: slugA, initData: initFor(tgInactive) })).status === 403);
  check("home: sessiyasiz 401", (await fetch(`${BASE}/api/miniapp/home`)).status === 401);

  // ---------- Muvaffaqiyatli kirish ----------
  const okRes = await post('/api/miniapp/auth', { markaz: slugA, initData: initFor(tgStudent) });
  const okJson = await okRes.json();
  const studentCookie = cookieOf(okRes);
  check("auth: o'quvchi kirdi, cookie berildi", okRes.status === 200 && okJson.user.role === 'STUDENT' && studentCookie.startsWith('crm_token='), JSON.stringify(okJson));
  const home = await fetch(`${BASE}/api/miniapp/home`, { headers: { cookie: studentCookie } });
  const hj = await home.json();
  check("home: o'quvchi modullari (portal, vazifa, ball, kutubxona, yordam)", home.status === 200 && hj.modules.map((m) => m.key).join() === 'portal,homework,rewards,library,help', JSON.stringify(hj.modules));
  check("home: o'quvchi faqat o'z balansini ko'radi", hj.cards.length === 1 && hj.user.fullName === student.fullName);
  const parentRes = await post('/api/miniapp/auth', { markaz: slugA, initData: initFor(tgParent) });
  const ph = await (await fetch(`${BASE}/api/miniapp/home`, { headers: { cookie: cookieOf(parentRes) } })).json();
  check('home: ota-ona farzandlari balansi, modul "parent"', ph.modules.some((m) => m.key === 'parent') && ph.cards.length === 1 && ph.cards[0].label.includes(student.fullName), JSON.stringify(ph.cards));
  const teacherRes = await post('/api/miniapp/auth', { markaz: slugA, initData: initFor(tgTeacher) });
  await prisma.staffTask.create({ data: { centerId: cid, title: 'T', assigneeId: teacher.id, createdById: admin.id, dueDate: '2020-01-01' } });
  const th = await (await fetch(`${BASE}/api/miniapp/home`, { headers: { cookie: cookieOf(teacherRes) } })).json();
  const tkeys = th.modules.map((m) => m.key);
  check("home: o'qituvchi modullari (vazifa, davomat, imtihon)", tkeys.includes('tasks') && tkeys.includes('attendance') && tkeys.includes('exams') && !tkeys.includes('parent'), tkeys.join());
  check("home: o'qituvchi vazifa ko'rsatkichi (kechikkan)", th.cards.some((c) => c.label === 'Ochiq vazifalar' && c.value === '1') && th.cards.some((c) => c.label === 'Kechikkan' && c.value === '1'));
  check('sessiya cookie mavjud sahifalarda ham ishlaydi (/api/student/portal)', (await fetch(`${BASE}/api/student/portal`, { headers: { cookie: studentCookie } })).status !== 401);

  // ---------- Markaz o'z boti ----------
  const ownToken = `555:OWN-${rand}`;
  await prisma.center.update({ where: { id: cid }, data: { telegramBotToken: sealSecret(ownToken), telegramBotUsername: `own_${rand}_bot` } });
  check("markaz o'z boti tokeni bilan imzolangan kirish", (await post('/api/miniapp/auth', { markaz: slugA, initData: initFor(tgStudent, ownToken) })).status === 200);
  check('platforma tokeni bilan ham (zaxira) kirish', (await post('/api/miniapp/auth', { markaz: slugA, initData: initFor(tgStudent) })).status === 200);
  check("boshqa markaz botining tokeni bu markazda 401", (await post('/api/miniapp/auth', { markaz: slugA, initData: initFor(tgStudent, '777:OTHER-CENTER') })).status === 401);

  // ---------- Sozlamalar (admin) ----------
  check("sozlama: reception 403", (await api(reception, 'GET', '/api/settings/miniapp')).status === 403);
  check("sozlama: o'quvchi 403", (await api(student, 'PUT', '/api/settings/miniapp', { appName: 'X' })).status === 403);
  check('sozlama: noto\'g\'ri rang 400', (await api(admin, 'PUT', '/api/settings/miniapp', { brandColor: 'qizil' })).status === 400);
  check('sozlama: http logo 400', (await api(admin, 'PUT', '/api/settings/miniapp', { logoUrl: 'http://x.uz/a.png' })).status === 400);
  check('sozlama: javascript: logo 400', (await api(admin, 'PUT', '/api/settings/miniapp', { logoUrl: 'javascript:alert(1)' })).status === 400);
  check("sozlama: noma'lum modul 400", (await api(admin, 'PUT', '/api/settings/miniapp', { hiddenModules: ['yoq'] })).status === 400);
  const put = await api(admin, 'PUT', '/api/settings/miniapp', {
    appName: 'Mening Markazim', brandColor: '#C2410C', logoUrl: 'https://cdn.example.uz/logo.png', welcomeText: 'Xush kelibsiz!',
    hiddenModules: ['homework'], contact: { phone: '+998901112233', telegram: '@markaz', address: 'Toshkent', workHours: '9:00-18:00' },
  });
  check('sozlama: saqlandi (rang kichik harfda)', put.status === 200 && put.json.config.brandColor === '#c2410c', JSON.stringify(put.json));
  const brj2 = await (await fetch(`${BASE}/api/miniapp/branding?markaz=${slugA}`)).json();
  check('brending: yangi nom/rang/logo/salomlashuv/aloqa', brj2.branding.appName === 'Mening Markazim' && brj2.branding.brandColor === '#c2410c' && brj2.branding.logoUrl === 'https://cdn.example.uz/logo.png' && brj2.branding.welcomeText === 'Xush kelibsiz!' && brj2.branding.contact.telegram === '@markaz');
  const hj2 = await (await fetch(`${BASE}/api/miniapp/home`, { headers: { cookie: studentCookie } })).json();
  check('yashirilgan modul ("homework") ko\'rinmaydi', !hj2.modules.some((m) => m.key === 'homework') && hj2.modules.some((m) => m.key === 'portal'));
  check("B markaz brendingiga ta'sir qilmagan", (await (await fetch(`${BASE}/api/miniapp/branding?markaz=${slugB}`)).json()).branding.appName === B.center.name);
  check('audit yozuvi bor', (await prisma.auditLog.count({ where: { centerId: cid, section: 'settings', entityType: 'Center' } })) >= 1);

  // ---------- Bot menyu tugmasi ----------
  check('menyu tugmasi: reception 403', (await api(reception, 'POST', '/api/settings/miniapp/menu-button')).status === 403);
  const mb = await api(admin, 'POST', '/api/settings/miniapp/menu-button');
  const call = tgCalls.find((c) => c.url.endsWith('/setChatMenuButton'));
  const cb = call ? JSON.parse(call.body) : null;
  check("menyu tugmasi: Telegram'ga to'g'ri havola yuborildi", mb.status === 200 && cb?.menu_button?.type === 'web_app' && cb.menu_button.web_app.url.endsWith(`/miniapp?markaz=${slugA}`) && cb.menu_button.web_app.url.startsWith('https://') && call.url.includes(ownToken), JSON.stringify({ mb, call }));
  const noBot = await api(adminB, 'POST', '/api/settings/miniapp/menu-button');
  check("menyu tugmasi: boti yo'q markazga 400 (platforma botiga tegilmaydi)", noBot.status === 400 && tgCalls.length === 1);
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
