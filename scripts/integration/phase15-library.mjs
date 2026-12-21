/**
 * Integratsiya tekshiruvi (HTTP): 15-bosqich — kutubxona.
 *
 * Qamrov: huquqlar; ISBN tekshiruvi va takrorlanmasligi; kategoriya/muallif; nusxa kodlari (ketma-ket, PARALLEL qo'shishda
 * takrorlanmaydi); filial bo'yicha mavjudlik; BIR NUSXA IKKI MARTA BERILMAYDI (parallel); o'quvchi limiti; muddat
 * (standart, noto'g'ri, o'tgan sana); qaytarish (ikki marta qaytarish bir marta), yo'qolgan, uzaytirish (≤2, parallel);
 * kechikkan hisob; o'quvchi profili va maxfiylik; eslatma cron (kuniga bir marta); markazlararo izolyatsiya.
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

const mkCenter = async (tag) => {
  const center = await prisma.center.create({ data: { name: `ITEST15 ${tag} ${rand}`, slug: `itest15-${tag}-${rand}` } });
  const branch = await prisma.branch.create({ data: { centerId: center.id, name: 'Asosiy', isMain: true } });
  const mkUser = (role, n, extra = {}) =>
    prisma.user.create({ data: { centerId: center.id, branchId: branch.id, fullName: `${role} ${tag} ${n} ${rand}`, email: `${role.toLowerCase()}${n}.${tag}.${rand}@itest15.local`, role, ...extra } });
  return { center, branch, mkUser };
};
const A = await mkCenter('a');
const B = await mkCenter('b');
const cid = A.center.id;
const branch2 = await prisma.branch.create({ data: { centerId: cid, name: 'Ikkinchi' } });
const admin = await A.mkUser('ADMIN', 1);
const reception = await A.mkUser('RECEPTION', 1);
const teacher = await A.mkUser('TEACHER', 1);
const s1 = await A.mkUser('STUDENT', 1, { studentCode: `L1${rand}` });
const s2 = await A.mkUser('STUDENT', 2);
const s3 = await A.mkUser('STUDENT', 3);
const sOff = await A.mkUser('STUDENT', 4, { isActive: false });
const parent = await A.mkUser('PARENT', 1);
const adminB = await B.mkUser('ADMIN', 1);
const sB = await B.mkUser('STUDENT', 1);
await prisma.parentStudent.create({ data: { centerId: cid, parentId: parent.id, studentId: s1.id } });

async function cleanup() {
  try {
    await prisma.center.deleteMany({ where: { id: { in: [A.center.id, B.center.id] } } });
  } catch (e) {
    console.log(`(tozalash o'tkazib yuborildi: ${String(e.message).split('\n').pop()})`);
  }
}
const ymd = (d) => new Date(d.getTime() + 5 * 3600e3).toISOString().slice(0, 10);
const todayY = ymd(new Date());
const plus = (n) => ymd(new Date(Date.now() + n * 86400e3));

try {
  // ---------- Ruxsatlar ----------
  check('kirishsiz katalog 401', (await api(null, 'GET', '/api/library/books')).status === 401);
  check("o'qituvchi katalogni ko'radi (200)", (await api(teacher, 'GET', '/api/library/books')).status === 200);
  check("o'qituvchi kitob qo'sha olmaydi (403)", (await api(teacher, 'POST', '/api/library/books', { title: 'X' })).status === 403);
  check("o'quvchi kitob qo'sha olmaydi (403)", (await api(s1, 'POST', '/api/library/books', { title: 'X' })).status === 403);
  check("o'quvchi qarzlar ro'yxatini ko'ra olmaydi (403)", (await api(s1, 'GET', '/api/library/loans')).status === 403);

  // ---------- Kategoriya / kitob / ISBN ----------
  const cat = await api(admin, 'POST', '/api/library/categories', { name: 'Ingliz tili' });
  check('kategoriya yaratildi', cat.status === 201);
  check('takroriy kategoriya (registrsiz) 409', (await api(admin, 'POST', '/api/library/categories', { name: 'ingliz TILI' })).status === 409);
  check('bo\'sh nomli kitob 400', (await api(admin, 'POST', '/api/library/books', { title: ' ' })).status === 400);
  check("noto'g'ri ISBN 400", (await api(admin, 'POST', '/api/library/books', { title: 'A', isbn: '9780306406158' })).status === 400);
  check('boshqa markaz kategoriyasi bilan 400', (await api(admin, 'POST', '/api/library/books', { title: 'A', categoryId: 'yoq-id' })).status === 400);
  const bk = await api(reception, 'POST', '/api/library/books', { title: 'Grammar in Use', author: 'Raymond Murphy', isbn: '978-0-306-40615-7', categoryId: cat.json.id, copies: 2, year: 2019 });
  check('kitob + 2 nusxa yaratildi (qabulxona)', bk.status === 201 && bk.json.codes?.length === 2, JSON.stringify(bk.json));
  check('nusxa kodlari KT-000001, KT-000002', bk.json.codes?.[0] === 'KT-000001' && bk.json.codes?.[1] === 'KT-000002', JSON.stringify(bk.json.codes));
  const bookId = bk.json.id;
  check('ISBN takrori 409', (await api(admin, 'POST', '/api/library/books', { title: 'Boshqa', isbn: '9780306406157' })).status === 409);
  const bk2 = await api(admin, 'POST', '/api/library/books', { title: 'Vocabulary', author: 'Raymond Murphy' });
  check('nusxasiz kitob yaratildi', bk2.status === 201 && bk2.json.codes.length === 0);
  const authors = (await api(admin, 'GET', '/api/library/authors')).json.authors;
  check('mualliflar ro\'yxati: 2 kitob', authors?.find((x) => x.name === 'Raymond Murphy')?.books === 2);

  // PARALLEL nusxa qo'shish: kodlar takrorlanmaydi
  const par = await Promise.all([1, 2, 3].map(() => api(admin, 'POST', '/api/library/copies', { bookId, count: 3, branchId: branch2.id })));
  const allCodes = (await prisma.libraryCopy.findMany({ where: { centerId: cid }, select: { code: true } })).map((c) => c.code);
  check('parallel nusxa qo\'shish: barcha so\'rovlar 201', par.every((p) => p.status === 201), par.map((p) => p.status).join());
  check('parallel nusxa qo\'shishda kodlar noyob', new Set(allCodes).size === allCodes.length && allCodes.length === 11, `${allCodes.length}/${new Set(allCodes).size}`);
  check('nusxa sonidan ortiq (51) 400', (await api(admin, 'POST', '/api/library/copies', { bookId, count: 51 })).status === 400);
  check('boshqa markaz kitobiga nusxa 404', (await api(adminB, 'POST', '/api/library/copies', { bookId, count: 1 })).status === 404);

  // ---------- Katalog va filial bo'yicha mavjudlik ----------
  const cat1 = (await api(s1, 'GET', '/api/library/books?q=grammar')).json;
  check('katalog qidiruv (o\'quvchi)', cat1.items?.length === 1 && cat1.items[0].available === 11 && cat1.items[0].copies === 11);
  check('ISBN bo\'yicha qidiruv', (await api(s1, 'GET', '/api/library/books?q=9780306406157')).json.items?.length === 1);
  check('filial bo\'yicha mavjudlik', (await api(admin, 'GET', `/api/library/books?q=grammar&branchId=${branch2.id}`)).json.items[0].copies === 9);
  check('available=1 nusxasiz kitobni yashiradi', !(await api(admin, 'GET', '/api/library/books?available=1')).json.items.some((b) => b.title === 'Vocabulary'));
  const detS = await api(s1, 'GET', `/api/library/books/${bookId}`);
  check("o'quvchi kitob tafsilotida nusxa kodlari/qarzlar yo'q", detS.status === 200 && detS.json.copies === undefined && detS.json.loans.length === 0);
  const detA = await api(admin, 'GET', `/api/library/books/${bookId}`);
  check('xodim: nusxalar + filial inventari', detA.json.copies.length === 11 && detA.json.inventory.length === 2);
  check('boshqa markaz kitobi 404', (await api(adminB, 'GET', `/api/library/books/${bookId}`)).status === 404);
  const settings0 = await api(admin, 'GET', '/api/library/settings');
  check('sozlama standart 14 kun / 3 ta', settings0.json.config.loanDays === 14 && settings0.json.config.maxLoansPerStudent === 3);
  check("qabulxona sozlamani o'zgartira olmaydi", (await api(reception, 'PUT', '/api/library/settings', { loanDays: 7, maxLoansPerStudent: 2 })).status === 403);
  check("noto'g'ri sozlama 400", (await api(admin, 'PUT', '/api/library/settings', { loanDays: 0, maxLoansPerStudent: 2 })).status === 400);

  // ---------- Berish ----------
  const loan1 = await api(reception, 'POST', '/api/library/loans', { copy: 'KT-000001', studentId: s1.id });
  check('kitob berildi (kod bo\'yicha), muddat = bugun + 14', loan1.status === 201 && loan1.json.dueDate === plus(14), JSON.stringify(loan1.json));
  check('nusxa holati LOANED', (await prisma.libraryCopy.findFirst({ where: { centerId: cid, code: 'KT-000001' } })).status === 'LOANED');
  const dup = await api(reception, 'POST', '/api/library/loans', { copy: 'KT-000001', studentId: s2.id });
  check('berilgan nusxani qayta berib bo\'lmaydi (409)', dup.status === 409, JSON.stringify(dup.json));
  check('kod kichik harfda ham topiladi', (await api(reception, 'POST', '/api/library/loans', { copy: 'kt-000001', studentId: s2.id })).status === 409);
  check('nusxa topilmadi 404', (await api(reception, 'POST', '/api/library/loans', { copy: 'KT-999999', studentId: s2.id })).status === 404);
  check("faol bo'lmagan o'quvchiga 403", (await api(reception, 'POST', '/api/library/loans', { copy: 'KT-000002', studentId: sOff.id })).status === 403);
  check("boshqa markaz o'quvchisiga 404", (await api(reception, 'POST', '/api/library/loans', { copy: 'KT-000002', studentId: sB.id })).status === 404);
  check("o'tgan sana bilan 400", (await api(reception, 'POST', '/api/library/loans', { copy: 'KT-000002', studentId: s2.id, dueDate: plus(-1) })).status === 400);
  check("noto'g'ri sana 400", (await api(reception, 'POST', '/api/library/loans', { copy: 'KT-000002', studentId: s2.id, dueDate: '2026-13-45' })).status === 400);
  check("o'qituvchi kitob bera olmaydi (403)", (await api(teacher, 'POST', '/api/library/loans', { copy: 'KT-000002', studentId: s2.id })).status === 403);
  check("boshqa markaz xodimi nusxani bera olmaydi (404)", (await api(adminB, 'POST', '/api/library/loans', { copy: 'KT-000002', studentId: sB.id })).status === 404);

  // PARALLEL: bitta nusxa, 5 ta so'rov, 3 xil o'quvchi -> aynan bittasi
  const racers = [s2, s3, s2, s3, s2];
  const race = await Promise.all(racers.map((s) => api(reception, 'POST', '/api/library/loans', { copy: 'KT-000002', studentId: s.id })));
  check('parallel: bitta nusxa faqat bir marta beriladi', race.filter((r) => r.status === 201).length === 1 && race.filter((r) => r.status === 409).length === 4, race.map((r) => r.status).join());
  check('parallel: ochiq qarz bitta', (await prisma.libraryLoan.count({ where: { copyId: (await prisma.libraryCopy.findFirst({ where: { centerId: cid, code: 'KT-000002' } })).id, returnedAt: null } })) === 1);

  // O'quvchi limiti (3 ta): s1 da 1 ta bor; 2 ta yana -> 3; to'rtinchi rad
  const l2 = await api(reception, 'POST', '/api/library/loans', { copy: 'KT-000003', studentId: s1.id, dueDate: plus(3) });
  const l3 = await api(reception, 'POST', '/api/library/loans', { copy: 'KT-000004', studentId: s1.id });
  check("o'quvchiga 3 tagacha berildi", l2.status === 201 && l3.status === 201 && l2.json.dueDate === plus(3));
  check('4-kitob limit sababli 409', (await api(reception, 'POST', '/api/library/loans', { copy: 'KT-000005', studentId: s1.id })).status === 409);
  const raceLimit = await Promise.all(['KT-000006', 'KT-000007', 'KT-000008', 'KT-000009'].map((c) => api(reception, 'POST', '/api/library/loans', { copy: c, studentId: s3.id })));
  // s3 da parallel bahsdan 0 yoki 1 ta qarz bo'lishi mumkin (KT-000002 g'olibiga bog'liq)
  const s3open = await prisma.libraryLoan.count({ where: { centerId: cid, studentId: s3.id, returnedAt: null } });
  check('parallel: limitdan oshib ketmaydi', s3open <= 3 && raceLimit.some((r) => r.status === 409), `open=${s3open} ${raceLimit.map((r) => r.status).join()}`);

  // ---------- Skaner ----------
  const scan = await api(reception, 'GET', '/api/library/copies/KT-000001');
  check('skaner: nusxa + joriy qarz egasi', scan.status === 200 && scan.json.loan?.student?.id === s1.id && scan.json.copy.status === 'LOANED');
  check("o'quvchi skanerdan foydalana olmaydi (403)", (await api(s1, 'GET', '/api/library/copies/KT-000001')).status === 403);
  check('skaner: mavjud bo\'lmagan kod 404', (await api(reception, 'GET', '/api/library/copies/KT-777777')).status === 404);
  check('LOANED nusxani qo\'lda LOST qilib bo\'lmaydi (409)', (await api(admin, 'PATCH', `/api/library/copies/${scan.json.copy.id}`, { status: 'LOST' })).status === 409);
  check("LOANED ga qo'lda o'tkazib bo'lmaydi (400)", (await api(admin, 'PATCH', `/api/library/copies/${(await prisma.libraryCopy.findFirst({ where: { centerId: cid, code: 'KT-000010' } })).id}`, { status: 'LOANED' })).status === 400);

  // ---------- Ro'yxatlar, kechikish, hisob ----------
  await prisma.libraryLoan.update({ where: { id: l2.json.id }, data: { dueDate: plus(-5) } }); // sun'iy kechikish
  const open = (await api(reception, 'GET', '/api/library/loans?status=open')).json;
  check('qarzlar soni: ochiq/kechikkan hisoblanadi', open.counts.overdue === 1 && open.counts.open >= 3, JSON.stringify(open.counts));
  const od = (await api(reception, 'GET', '/api/library/loans?status=overdue')).json;
  check('kechikkanlar ro\'yxati', od.items.length === 1 && od.items[0].state === 'OVERDUE' && od.items[0].id === l2.json.id);
  check('qidiruv: o\'quvchi kodi bo\'yicha', (await api(reception, 'GET', `/api/library/loans?q=${s1.studentCode}`)).json.items.length === 3);

  // ---------- Uzaytirish ----------
  const r1 = await api(reception, 'PATCH', `/api/library/loans/${loan1.json.id}`, { action: 'renew' });
  check('uzaytirish: +14 kun', r1.status === 200 && r1.json.dueDate === plus(28) && r1.json.renewals === 1, JSON.stringify(r1.json));
  check("uzaytirishda muddat qisqarmaydi (400)", (await api(reception, 'PATCH', `/api/library/loans/${loan1.json.id}`, { action: 'renew', dueDate: plus(20) })).status === 400);
  const r2 = await api(reception, 'PATCH', `/api/library/loans/${loan1.json.id}`, { action: 'renew', dueDate: plus(40) });
  check("ikkinchi uzaytirish ruxsat (maxsus sana)", r2.status === 200 && r2.json.renewals === 2);
  check("3-uzaytirish 409 (≤2)", (await api(reception, 'PATCH', `/api/library/loans/${loan1.json.id}`, { action: 'renew' })).status === 409);
  const rr = await Promise.all([1, 2, 3].map(() => api(reception, 'PATCH', `/api/library/loans/${l3.json.id}`, { action: 'renew' })));
  check('parallel uzaytirish: ko\'pi bilan 2 ta muvaffaqiyat, hisoblagich ≤2', rr.filter((r) => r.status === 200).length <= 2 && (await prisma.libraryLoan.findUnique({ where: { id: l3.json.id } })).renewals <= 2, rr.map((r) => r.status).join());
  check("o'qituvchi uzaytira olmaydi (403)", (await api(teacher, 'PATCH', `/api/library/loans/${l3.json.id}`, { action: 'renew' })).status === 403);
  check("noto'g'ri amal 400", (await api(reception, 'PATCH', `/api/library/loans/${l3.json.id}`, { action: 'x' })).status === 400);

  // ---------- Eslatma (cron) ----------
  const cron0 = await fetch(`${BASE}/api/cron/library`);
  check('cron: sirsiz 401', cron0.status === 401);
  const cronHdr = { authorization: `Bearer ${process.env.CRON_SECRET || 'itest-cron'}` };
  const c1 = await (await fetch(`${BASE}/api/cron/library`, { headers: cronHdr })).json();
  check('cron: kechikkan qarz uchun eslatma belgilandi', c1.sent >= 1, JSON.stringify(c1));
  const marked = await prisma.libraryLoan.findUnique({ where: { id: l2.json.id } });
  check('lastReminderOn = bugun', marked.lastReminderOn === todayY);
  const c2 = await (await fetch(`${BASE}/api/cron/library`, { headers: cronHdr })).json();
  check('cron takror chaqirilsa qayta yubormaydi', c2.sent === 0, JSON.stringify(c2));

  // ---------- Qaytarish ----------
  const ret = await Promise.all([1, 2, 3].map(() => api(reception, 'PATCH', `/api/library/loans/${l2.json.id}`, { action: 'return' })));
  check('parallel qaytarish: aynan bitta muvaffaqiyat', ret.filter((r) => r.status === 200).length === 1 && ret.filter((r) => r.status === 409).length === 2, ret.map((r) => r.status).join());
  check('qaytgach nusxa AVAILABLE', (await prisma.libraryCopy.findFirst({ where: { centerId: cid, code: 'KT-000003' } })).status === 'AVAILABLE');
  check('qaytarilgan qarzni uzaytirib bo\'lmaydi (409)', (await api(reception, 'PATCH', `/api/library/loans/${l2.json.id}`, { action: 'renew' })).status === 409);
  const again = await api(reception, 'POST', '/api/library/loans', { copy: 'KT-000003', studentId: s2.id });
  check('qaytgan nusxa qayta beriladi', again.status === 201);
  const lost = await api(reception, 'PATCH', `/api/library/loans/${l3.json.id}`, { action: 'lost' });
  check("yo'qolgan deb qaytarildi: nusxa LOST", lost.status === 200 && (await prisma.libraryCopy.findFirst({ where: { centerId: cid, code: 'KT-000004' } })).status === 'LOST');
  check("LOST nusxani berib bo'lmaydi (409)", (await api(reception, 'POST', '/api/library/loans', { copy: 'KT-000004', studentId: s2.id })).status === 409);
  check('RETIRED nusxa: hisobdan chiqarish', (await api(admin, 'PATCH', `/api/library/copies/${(await prisma.libraryCopy.findFirst({ where: { centerId: cid, code: 'KT-000010' } })).id}`, { status: 'RETIRED' })).status === 200);
  check("RETIRED nusxani berib bo'lmaydi (409)", (await api(reception, 'POST', '/api/library/loans', { copy: 'KT-000010', studentId: s2.id })).status === 409);
  check('boshqa markaz qarzini qaytara olmaydi (404)', (await api(adminB, 'PATCH', `/api/library/loans/${loan1.json.id}`, { action: 'return' })).status === 404);

  // ---------- Profil va maxfiylik ----------
  const pr = await api(s1, 'GET', '/api/library/students/me');
  check("o'quvchi o'z profili: joriy + tarix + statistika", pr.status === 200 && pr.json.stats.total === 3 && pr.json.history.length === 2 && pr.json.current.length === 1, JSON.stringify(pr.json.stats));
  check("o'quvchi boshqa o'quvchi profiliga 404", (await api(s1, 'GET', `/api/library/students/${s2.id}`)).status === 404);
  check("ota-ona farzandi profilini ko'radi", (await api(parent, 'GET', `/api/library/students/${s1.id}`)).status === 200);
  check("ota-ona boshqa bola profiliga 404", (await api(parent, 'GET', `/api/library/students/${s2.id}`)).status === 404);
  check("qabulxona har qanday o'quvchi profilini ko'radi", (await api(reception, 'GET', `/api/library/students/${s2.id}`)).status === 200);
  check("o'qituvchi o'quvchi profilini/qarzlarini ko'ra olmaydi (403)", (await api(teacher, 'GET', `/api/library/students/${s2.id}`)).status === 403 && (await api(teacher, 'GET', '/api/library/loans')).status === 403);
  check("boshqa markaz o'quvchisi profili 404", (await api(adminB, 'GET', `/api/library/students/${s1.id}`)).status === 404);
  check("ota-ona kitob berolmaydi (403)", (await api(parent, 'POST', '/api/library/loans', { copy: 'KT-000011', studentId: s1.id })).status === 403);

  // ---------- Kitobni katalogdan olish ----------
  check('kitobni faolsizlantirish', (await api(admin, 'PATCH', `/api/library/books/${bookId}`, { isActive: false })).status === 200);
  check("faolsiz kitob o'quvchi katalogida ko'rinmaydi", (await api(s1, 'GET', '/api/library/books?q=grammar')).json.items.length === 0);
  check("faolsiz kitob nusxasi berilmaydi (409)", (await api(reception, 'POST', '/api/library/loans', { copy: 'KT-000011', studentId: s2.id })).status === 409);
  await api(admin, 'PATCH', `/api/library/books/${bookId}`, { isActive: true });
  const upd = await api(admin, 'PATCH', `/api/library/books/${bookId}`, { isbn: '' });
  check('ISBN ni tozalash', upd.status === 200 && (await prisma.libraryBook.findUnique({ where: { id: bookId } })).isbn === null);
  check("sozlamani o'zgartirish (admin) ishlaydi", (await api(admin, 'PUT', '/api/library/settings', { loanDays: 7, maxLoansPerStudent: 2 })).status === 200);
  const s5 = await A.mkUser('STUDENT', 5);
  const ls = await api(reception, 'POST', '/api/library/loans', { copy: 'KT-000011', studentId: s5.id });
  check('yangi sozlama: muddat 7 kun', ls.status === 201 && ls.json.dueDate === plus(7), JSON.stringify(ls.json));

  // ---------- Invariantlar ----------
  const copies = await prisma.libraryCopy.findMany({ where: { centerId: cid } });
  let bad = 0;
  for (const c of copies) {
    const openLoans = await prisma.libraryLoan.count({ where: { copyId: c.id, returnedAt: null } });
    if (openLoans > 1) bad++;
    if ((c.status === 'LOANED') !== (openLoans === 1)) bad++;
  }
  check('har nusxada ko\'pi bilan 1 ochiq qarz; LOANED ⇔ ochiq qarz', bad === 0, `bad=${bad}`);
  check('audit yozuvlari bor', (await prisma.auditLog.count({ where: { centerId: cid, section: 'students' } })) >= 8);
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
