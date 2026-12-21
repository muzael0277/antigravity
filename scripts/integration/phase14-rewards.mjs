/**
 * Integratsiya tekshiruvi (HTTP): 14-bosqich — o'yinlashtirish.
 *
 * Qamrov: huquqlar (o'quvchi/ota-ona/xodim/o'qituvchi/rahbar); ball berish validatsiyasi va o'qituvchi doirasi;
 * manfiy balansning oldi olinadi; ball→tanga almashtirish (kurs sozlamasi, PARALLEL so'rovda ortiqcha sarf yo'q);
 * nishonlar (avtomatik, qo'lda, takrorlanmaydi); sovg'alar (kategoriya, rasm, filial); so'rov: tanga ushlanadi,
 * miqdor kamayadi, ikki marta so'rash/tugagan sovg'a/PARALLEL so'rov; tasdiqlash→topshirish; rad/bekor qilishda
 * tanga qaytadi (bir marta) va miqdor tiklanadi; reyting (ismlar maskalangan); markazlararo izolyatsiya.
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
  const center = await prisma.center.create({ data: { name: `ITEST14 ${tag} ${rand}`, slug: `itest14-${tag}-${rand}` } });
  const branch = await prisma.branch.create({ data: { centerId: center.id, name: 'Asosiy', isMain: true } });
  const mkUser = (role, n, extra = {}) =>
    prisma.user.create({ data: { centerId: center.id, branchId: branch.id, fullName: `${role} ${tag} ${n} ${rand}`, email: `${role.toLowerCase()}${n}.${tag}.${rand}@itest14.local`, role, ...extra } });
  return { center, branch, mkUser };
};
const A = await mkCenter('a');
const B = await mkCenter('b');
const cid = A.center.id;
const branch2 = await prisma.branch.create({ data: { centerId: cid, name: 'Ikkinchi' } });
const admin = await A.mkUser('ADMIN', 1);
const reception = await A.mkUser('RECEPTION', 1);
const teacher = await A.mkUser('TEACHER', 1);
const teacher2 = await A.mkUser('TEACHER', 2);
const s1 = await A.mkUser('STUDENT', 1);
const s2 = await A.mkUser('STUDENT', 2);
const s3 = await A.mkUser('STUDENT', 3, { branchId: branch2.id });
const sOut = await A.mkUser('STUDENT', 4); // o'qituvchi guruhida emas
const parent = await A.mkUser('PARENT', 1);
const adminB = await B.mkUser('ADMIN', 1);
const sB = await B.mkUser('STUDENT', 1);
await prisma.parentStudent.create({ data: { centerId: cid, parentId: parent.id, studentId: s1.id } });
const course = await prisma.course.create({ data: { centerId: cid, name: 'K', monthlyFee: 1 } });
const mkGroup = (name, t) => prisma.group.create({ data: { centerId: cid, branchId: A.branch.id, courseId: course.id, teacherId: t.id, name, daysOfWeek: '1,3,5', startTime: '10:00', endTime: '11:00', isActive: true } });
const G1 = await mkGroup('G1', teacher);
const G2 = await mkGroup('G2', teacher2);
for (const s of [s1, s2, s3]) await prisma.groupStudent.create({ data: { centerId: cid, groupId: G1.id, studentId: s.id } });
await prisma.groupStudent.create({ data: { centerId: cid, groupId: G2.id, studentId: sOut.id } });

async function cleanup() {
  try {
    await prisma.center.deleteMany({ where: { id: { in: [A.center.id, B.center.id] } } });
  } catch (e) {
    console.log(`(tozalash o'tkazib yuborildi: ${String(e.message).split('\n').pop()})`);
  }
}

const sum = async (model, studentId) => (await prisma[model].aggregate({ where: { studentId }, _sum: { amount: true } }))._sum.amount ?? 0;
const me = async (u, q = '') => (await api(u, 'GET', `/api/gamification/me${q}`)).json;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

try {
  // ---------- Huquqlar va ball berish ----------
  check('anonim: 401', (await api(null, 'GET', '/api/gamification/me')).status === 401);
  check("o'quvchi ball bera olmaydi (403)", (await api(s1, 'POST', '/api/gamification/points', { studentId: s1.id, amount: 5 })).status === 403);
  check('ota-ona ball bera olmaydi (403)', (await api(parent, 'POST', '/api/gamification/points', { studentId: s1.id, amount: 5 })).status === 403);
  check('reception ball bera olmaydi (403)', (await api(reception, 'POST', '/api/gamification/points', { studentId: s1.id, amount: 5 })).status === 403);
  for (const bad of [0, 1.5, 20000, 'x']) {
    check(`ball noto'g'ri (${bad}): 400`, (await api(admin, 'POST', '/api/gamification/points', { studentId: s1.id, amount: bad })).status === 400);
  }
  check("o'quvchi tanlanmagan: 400", (await api(admin, 'POST', '/api/gamification/points', { amount: 5 })).status === 400);
  check("o'qituvchi o'z o'quvchisiga ball berdi", (await api(teacher, 'POST', '/api/gamification/points', { studentId: s1.id, amount: 30, note: 'Faol' })).status === 200);
  check("o'qituvchi boshqa guruh o'quvchisiga: 404", (await api(teacher, 'POST', '/api/gamification/points', { studentId: sOut.id, amount: 5 })).status === 404);
  check("o'qituvchi ayira olmaydi: 400", (await api(teacher, 'POST', '/api/gamification/points', { studentId: s1.id, amount: -5 })).status === 400);
  check("o'qituvchi 100 dan ko'p bera olmaydi: 400", (await api(teacher, 'POST', '/api/gamification/points', { studentId: s1.id, amount: 101 })).status === 400);
  check("boshqa markaz o'quvchisi: 404", (await api(admin, 'POST', '/api/gamification/points', { studentId: sB.id, amount: 5 })).status === 404);
  check("ota-ona o'quvchi ma'lumotini (staff endpoint) ko'ra olmaydi", (await api(parent, 'GET', `/api/gamification/students/${s1.id}`)).status === 403);
  check("o'qituvchi boshqa guruh o'quvchisi tarixiga 404", (await api(teacher, 'GET', `/api/gamification/students/${sOut.id}`)).status === 404);
  const multi = await api(admin, 'POST', '/api/gamification/points', { studentIds: [s2.id, s3.id], amount: 100, reason: 'EXAM', note: 'Imtihon' });
  check("rahbar bir nechta o'quvchiga ball berdi", multi.status === 200 && multi.json.results.length === 2);
  check('ball balansi: s1=30, s2=100', (await sum('pointEntry', s1.id)) === 30 && (await sum('pointEntry', s2.id)) === 100);
  const neg = await api(admin, 'POST', '/api/gamification/points', { studentId: s1.id, amount: -50 });
  check("manfiy balansga tushirib bo'lmaydi (409), balans o'zgarmagan", neg.status === 409 && (await sum('pointEntry', s1.id)) === 30, JSON.stringify(neg.json));
  check('rahbar ball ayirdi (balans ichida)', (await api(admin, 'POST', '/api/gamification/points', { studentId: s1.id, amount: -5, note: 'Tuzatish' })).status === 200 && (await sum('pointEntry', s1.id)) === 25);

  // ---------- Kurs sozlamasi ----------
  const cfg0 = await api(admin, 'GET', '/api/gamification/settings');
  check('kurs standart 10:1', cfg0.json.config.pointsPerCoin === 10 && cfg0.json.canEdit === true);
  check('kurs: reception 403', (await api(reception, 'PUT', '/api/gamification/settings', { pointsPerCoin: 5 })).status === 403);
  check("kurs: noto'g'ri 400", (await api(admin, 'PUT', '/api/gamification/settings', { pointsPerCoin: 0 })).status === 400 && (await api(admin, 'PUT', '/api/gamification/settings', { pointsPerCoin: 'a' })).status === 400);

  // ---------- Almashtirish ----------
  check('almashtirish: xodim 403', (await api(admin, 'POST', '/api/gamification/convert', { coins: 1 })).status === 403);
  check('almashtirish: noto\'g\'ri son 400', (await api(s2, 'POST', '/api/gamification/convert', { coins: 0 })).status === 400 && (await api(s2, 'POST', '/api/gamification/convert', { coins: 1.5 })).status === 400);
  const cv = await api(s2, 'POST', '/api/gamification/convert', { coins: 3 });
  check('almashtirish 3 tanga = 30 ball', cv.status === 200 && cv.json.points === 70 && cv.json.coins === 3 && cv.json.spent === 30, JSON.stringify(cv.json));
  check("ball yetmasa 409 va hech narsa o'zgarmaydi", (await api(s1, 'POST', '/api/gamification/convert', { coins: 3 })).status === 409 && (await sum('pointEntry', s1.id)) === 25 && (await sum('coinEntry', s1.id)) === 0);
  // PARALLEL: 70 ball, 5 tanga = 50 ball -> faqat 1 ta o'tadi
  const par = await Promise.all([1, 2, 3, 4].map(() => api(s2, 'POST', '/api/gamification/convert', { coins: 5 })));
  const okc = par.filter((p) => p.status === 200).length;
  check('parallel almashtirish: faqat bittasi o\'tdi, ball manfiy emas', okc === 1 && (await sum('pointEntry', s2.id)) === 20 && (await sum('coinEntry', s2.id)) === 8, `ok=${okc} pts=${await sum('pointEntry', s2.id)}`);
  check('kurs 5:1 ga o\'zgartirildi', (await api(admin, 'PUT', '/api/gamification/settings', { pointsPerCoin: 5 })).status === 200);
  const cv2 = await api(s2, 'POST', '/api/gamification/convert', { coins: 4 });
  check('yangi kurs bo\'yicha: 4 tanga = 20 ball', cv2.status === 200 && cv2.json.spent === 20 && cv2.json.points === 0 && cv2.json.coins === 12, JSON.stringify(cv2.json));
  await api(admin, 'PUT', '/api/gamification/settings', { pointsPerCoin: 10 });

  // ---------- Nishonlar ----------
  check("nishon: o'quvchi yarata olmaydi", (await api(s1, 'POST', '/api/gamification/badges', { name: 'X' })).status === 403);
  check('nishon: avtomatik uchun chegarasiz 400', (await api(admin, 'POST', '/api/gamification/badges', { name: 'X', metric: 'POINTS_EARNED' })).status === 400);
  const b50 = await api(admin, 'POST', '/api/gamification/badges', { name: 'Faol 50', icon: '⭐', metric: 'POINTS_EARNED', threshold: 50 });
  const bMan = await api(admin, 'POST', '/api/gamification/badges', { name: "Yilning o'quvchisi", icon: '🏆' });
  check('nishonlar yaratildi', b50.status === 201 && bMan.status === 201);
  await api(admin, 'POST', '/api/gamification/points', { studentId: s1.id, amount: 20 }); // jami to'plangan 50
  let m1 = await me(s1);
  check("avtomatik nishon: to'plangan 50 ball chegarasida", m1.badges.some((b) => b.name === 'Faol 50') && m1.earned === 50, JSON.stringify(m1.badges));
  await api(admin, 'POST', '/api/gamification/points', { studentId: s1.id, amount: 10 });
  m1 = await me(s1);
  check('nishon takrorlanmaydi', m1.badges.filter((b) => b.name === 'Faol 50').length === 1);
  check("ball ayirish to'plangan ballni kamaytirmaydi", (await api(admin, 'POST', '/api/gamification/points', { studentId: s1.id, amount: -10 })).status === 200 && (await me(s1)).earned === 60);
  check("qo'lda nishon: o'qituvchi o'z o'quvchisiga", (await api(teacher, 'POST', `/api/gamification/badges/${bMan.json.id}/award`, { studentId: s1.id })).status === 200);
  check('qo\'lda nishon takror: 409', (await api(admin, 'POST', `/api/gamification/badges/${bMan.json.id}/award`, { studentId: s1.id })).status === 409);
  check("qo'lda nishon: boshqa guruh o'quvchisi 404 (o'qituvchi)", (await api(teacher, 'POST', `/api/gamification/badges/${bMan.json.id}/award`, { studentId: sOut.id })).status === 404);
  check("o'quvchi nishon bera olmaydi", (await api(s1, 'POST', `/api/gamification/badges/${bMan.json.id}/award`, { studentId: s1.id })).status === 403);
  check('nishonlar ro\'yxati: soni', (await api(admin, 'GET', '/api/gamification/badges')).json.badges.find((b) => b.id === b50.json.id)?.awarded === 1);

  // ---------- Sovg'alar do'koni ----------
  check("kategoriya: o'quvchi 403", (await api(s1, 'POST', '/api/rewards/categories', { name: 'X' })).status === 403);
  const cat = await api(admin, 'POST', '/api/rewards/categories', { name: 'Kanselyariya' });
  check('kategoriya yaratildi, takror 409', cat.status === 201 && (await api(admin, 'POST', '/api/rewards/categories', { name: 'kanselyariya' })).status === 409);
  for (const bad of [{ name: '', coinPrice: 5, stock: 1 }, { name: 'X', coinPrice: 0, stock: 1 }, { name: 'X', coinPrice: 5, stock: -1 }, { name: 'X', coinPrice: 2.5, stock: 1 }, { name: 'X', coinPrice: 5, stock: 1, categoryId: 'yoq' }]) {
    check(`sovg'a noto'g'ri (${JSON.stringify(bad)}): 400`, (await api(admin, 'POST', '/api/rewards/items', bad)).status === 400);
  }
  check("sovg'a: o'quvchi qo'sha olmaydi", (await api(s1, 'POST', '/api/rewards/items', { name: 'X', coinPrice: 5, stock: 1 })).status === 403);
  check("sovg'a: boshqa markaz filiali 400", (await api(admin, 'POST', '/api/rewards/items', { name: 'X', coinPrice: 5, stock: 1, branchIds: [B.branch.id] })).status === 400);
  const mkItem = async (name, price, stock, extra = {}) => (await api(admin, 'POST', '/api/rewards/items', { name, coinPrice: price, stock, categoryId: cat.json.id, ...extra })).json.id;
  const I_pen = await mkItem('Ruchka', 2, 5);
  const I_one = await mkItem('Noyob kitob', 1, 1);
  const I_big = await mkItem('Katta sovg\'a', 1000, 5);
  const I_br2 = await mkItem('Ikkinchi filial sovg\'asi', 1, 5, { branchIds: [branch2.id] });
  const I_off = await mkItem('Nofaol', 1, 5, { isActive: false });
  // rasm
  const fdBad = new FormData(); fdBad.set('file', new File(['<svg onload=alert(1)></svg>'], 'x.svg', { type: 'image/svg+xml' }));
  check('rasm: SVG rad etiladi (400)', (await raw(admin, 'POST', `/api/rewards/items/${I_pen}/image`, fdBad, true)).status === 400);
  const fdOk = new FormData(); fdOk.set('file', new File([png], 'a.png', { type: 'image/png' }));
  check('rasm: PNG yuklandi', (await raw(admin, 'POST', `/api/rewards/items/${I_pen}/image`, fdOk, true)).status === 200);
  const img = await raw(s1, 'GET', `/api/rewards/items/${I_pen}/image`);
  check('rasm: to\'g\'ri turi va nosniff', img.status === 200 && img.headers.get('content-type') === 'image/png' && img.headers.get('x-content-type-options') === 'nosniff');
  check("rasm: boshqa markaz ko'ra olmaydi (404)", (await raw(adminB, 'GET', `/api/rewards/items/${I_pen}/image`)).status === 404);
  // ro'yxat ko'rinishi
  const listS1 = (await api(s1, 'GET', '/api/rewards/items')).json.items.map((i) => i.id);
  check("o'quvchi: nofaol va boshqa filial sovg'asini ko'rmaydi", listS1.includes(I_pen) && !listS1.includes(I_off) && !listS1.includes(I_br2));
  check("filial o'quvchisi (s3) o'z filial sovg'asini ko'radi", (await api(s3, 'GET', '/api/rewards/items')).json.items.some((i) => i.id === I_br2));
  check("rahbar hammasini ko'radi (nofaol ham)", (await api(admin, 'GET', '/api/rewards/items')).json.items.some((i) => i.id === I_off));
  check("o'quvchi ro'yxatida filial ma'lumoti yo'q", (await api(s1, 'GET', '/api/rewards/items')).json.items.every((i) => i.branchIds === undefined));

  // ---------- So'rovlar ----------
  const coins1 = () => sum('coinEntry', s1.id);
  check("tanga yetmasa 409 (hech narsa o'zgarmaydi)", (await api(s1, 'POST', '/api/rewards/redemptions', { itemId: I_big })).status === 409 && (await prisma.rewardItem.findUnique({ where: { id: I_big } })).stock === 5);
  check("boshqa filial sovg'asi: 403", (await api(s1, 'POST', '/api/rewards/redemptions', { itemId: I_br2 })).status === 403);
  check("nofaol sovg'a: 404", (await api(s1, 'POST', '/api/rewards/redemptions', { itemId: I_off })).status === 404);
  check("xodim so'rov yubora olmaydi", (await api(admin, 'POST', '/api/rewards/redemptions', { itemId: I_pen })).status === 403);
  // s1 ga tanga: 40 ball -> 4 tanga (kurs 10:1)
  await api(s1, 'POST', '/api/gamification/convert', { coins: 4 });
  check('s1 tangasi 4', (await coins1()) === 4);
  const r1 = await api(s1, 'POST', '/api/rewards/redemptions', { itemId: I_pen });
  check("so'rov: tanga ushlandi (4→2), miqdor 5→4", r1.status === 201 && (await coins1()) === 2 && (await prisma.rewardItem.findUnique({ where: { id: I_pen } })).stock === 4, JSON.stringify(r1.json));
  const dbl = await Promise.all([1, 2, 3].map(() => api(s1, 'POST', '/api/rewards/redemptions', { itemId: I_pen })));
  check('ikki marta (parallel) so\'rash: hammasi 409, tanga o\'zgarmagan', dbl.every((d) => d.status === 409) && (await coins1()) === 2);
  // narx o'zgarsa so'rovdagi narx o'zgarmaydi
  await api(admin, 'PATCH', `/api/rewards/items/${I_pen}`, { coinPrice: 9 });
  const myR = (await api(s1, 'GET', '/api/rewards/redemptions')).json.redemptions;
  check("so'rovdagi narx o'zgarmaydi (2)", myR.length === 1 && myR[0].coinPrice === 2 && myR[0].status === 'PENDING');
  check("sovg'a tahrirlash: o'quvchi 403, noto'g'ri 400", (await api(s1, 'PATCH', `/api/rewards/items/${I_pen}`, { coinPrice: 1 })).status === 403 && (await api(admin, 'PATCH', `/api/rewards/items/${I_pen}`, { coinPrice: 0 })).status === 400);
  await api(admin, 'PATCH', `/api/rewards/items/${I_pen}`, { coinPrice: 2 });
  check("o'qituvchi so'rovlar ro'yxatini ko'ra olmaydi (403)", (await api(teacher, 'GET', '/api/rewards/redemptions')).status === 403 && (await api(parent, 'GET', '/api/rewards/redemptions')).status === 403);
  const admList = (await api(admin, 'GET', '/api/rewards/redemptions?status=PENDING')).json.redemptions;
  check("rahbar: so'rovlar ro'yxati (o'quvchi ismi bilan)", admList.length === 1 && admList[0].studentName === s1.fullName);
  const R1 = r1.json.id;
  check("o'quvchi boshqa o'quvchi so'rovini bekor qila olmaydi (404)", (await api(s2, 'PATCH', `/api/rewards/redemptions/${R1}`, { action: 'cancel' })).status === 404);
  check("o'quvchi tasdiqlay olmaydi (403)", (await api(s1, 'PATCH', `/api/rewards/redemptions/${R1}`, { action: 'approve' })).status === 403);
  check("xodim (reception) tasdiqlay olmaydi (403)", (await api(reception, 'PATCH', `/api/rewards/redemptions/${R1}`, { action: 'approve' })).status === 403);
  check("topshirish tasdiqlashdan oldin mumkin emas (409)", (await api(admin, 'PATCH', `/api/rewards/redemptions/${R1}`, { action: 'deliver' })).status === 409);
  const ap = await Promise.all([1, 2].map(() => api(admin, 'PATCH', `/api/rewards/redemptions/${R1}`, { action: 'approve' })));
  check('parallel tasdiqlash: bittasi o\'tdi, ikkinchisi 409', ap.filter((x) => x.status === 200).length === 1 && ap.filter((x) => x.status === 409).length === 1);
  check("tasdiqlangandan keyin o'quvchi bekor qila olmaydi (403)", (await api(s1, 'PATCH', `/api/rewards/redemptions/${R1}`, { action: 'cancel' })).status === 403);
  check('topshirildi', (await api(admin, 'PATCH', `/api/rewards/redemptions/${R1}`, { action: 'deliver' })).status === 200);
  check('topshirilgan so\'rov qaytarilmaydi (reject/cancel 409), takror topshirish 409', (await api(admin, 'PATCH', `/api/rewards/redemptions/${R1}`, { action: 'reject' })).status === 409 && (await api(admin, 'PATCH', `/api/rewards/redemptions/${R1}`, { action: 'cancel' })).status === 409 && (await api(admin, 'PATCH', `/api/rewards/redemptions/${R1}`, { action: 'deliver' })).status === 409);
  check("topshirilgandan keyin tanga qaytmagan (2) va miqdor 4", (await coins1()) === 2 && (await prisma.rewardItem.findUnique({ where: { id: I_pen } })).stock === 4);
  check("noma'lum amal 400", (await api(admin, 'PATCH', `/api/rewards/redemptions/${R1}`, { action: 'x' })).status === 400);

  // rad etish -> qaytarish (bir marta, parallel ham)
  const r2 = await api(s1, 'POST', '/api/rewards/redemptions', { itemId: I_one });
  check("so'rov 2: tanga 2→1, miqdor 1→0", r2.status === 201 && (await coins1()) === 1 && (await prisma.rewardItem.findUnique({ where: { id: I_one } })).stock === 0);
  const rj = await Promise.all([1, 2, 3].map(() => api(admin, 'PATCH', `/api/rewards/redemptions/${r2.json.id}`, { action: 'reject' })));
  check('parallel rad etish: bitta o\'tdi, tanga FAQAT BIR MARTA qaytdi', rj.filter((x) => x.status === 200).length === 1 && (await coins1()) === 2 && (await prisma.coinEntry.count({ where: { centerId: cid, dedupeKey: `redeem-refund:${r2.json.id}` } })) === 1, `coins=${await coins1()}`);
  check('rad etilgach miqdor tiklandi (1)', (await prisma.rewardItem.findUnique({ where: { id: I_one } })).stock === 1);
  // tugagan sovg'a + parallel
  await api(s2, 'POST', '/api/gamification/convert', { coins: 0 }).catch(() => {});
  await api(admin, 'POST', '/api/gamification/points', { studentIds: [s2.id, s3.id], amount: 50 });
  await api(s2, 'POST', '/api/gamification/convert', { coins: 5 });
  await api(s3, 'POST', '/api/gamification/convert', { coins: 5 });
  const c2before = await sum('coinEntry', s2.id), c3before = await sum('coinEntry', s3.id);
  const race = await Promise.all([api(s2, 'POST', '/api/rewards/redemptions', { itemId: I_one }), api(s3, 'POST', '/api/rewards/redemptions', { itemId: I_one })]);
  const won = race.filter((x) => x.status === 201).length, lost = race.filter((x) => x.status === 409).length;
  const c2 = await sum('coinEntry', s2.id), c3 = await sum('coinEntry', s3.id);
  check('oxirgi dona uchun poyga: bittasi oldi, ikkinchisi 409; yutqazganning tangasi o\'zgarmagan', won === 1 && lost === 1 && (c2 + c3) === (c2before + c3before) - 1 && (await prisma.rewardItem.findUnique({ where: { id: I_one } })).stock === 0, `won=${won} lost=${lost}`);
  // o'quvchi o'zining kutilayotgan so'rovini bekor qiladi
  const winner = race[0].status === 201 ? s2 : s3;
  const wId = (race[0].status === 201 ? race[0] : race[1]).json.id;
  check("o'quvchi kutilayotgan so'rovni bekor qildi: tanga qaytdi, miqdor 1", (await api(winner, 'PATCH', `/api/rewards/redemptions/${wId}`, { action: 'cancel' })).status === 200 && (await sum('coinEntry', winner.id)) === (winner === s2 ? c2before : c3before) && (await prisma.rewardItem.findUnique({ where: { id: I_one } })).stock === 1);
  check('bekor qilingan so\'rovni qayta bekor qilib bo\'lmaydi (403/409)', [403, 409].includes((await api(winner, 'PATCH', `/api/rewards/redemptions/${wId}`, { action: 'cancel' })).status));
  // rahbar tasdiqlangan so'rovni bekor qiladi
  const r3 = await api(s1, 'POST', '/api/rewards/redemptions', { itemId: I_one });
  await api(admin, 'PATCH', `/api/rewards/redemptions/${r3.json.id}`, { action: 'approve' });
  const before3 = await coins1();
  check("rahbar tasdiqlangan so'rovni bekor qildi: tanga qaytdi", (await api(admin, 'PATCH', `/api/rewards/redemptions/${r3.json.id}`, { action: 'cancel' })).status === 200 && (await coins1()) === before3 + 1);
  check("boshqa markaz rahbari so'rovga tegolmaydi (404)", (await api(adminB, 'PATCH', `/api/rewards/redemptions/${r3.json.id}`, { action: 'approve' })).status === 404);

  // ---------- Reyting ----------
  const lb = await api(admin, 'GET', '/api/gamification/leaderboard?period=all');
  check("reyting: xodim to'liq ism va reyting ko'radi", lb.status === 200 && lb.json.rows.length >= 3 && lb.json.rows[0].rank === 1 && lb.json.rows.every((r) => r.fullName), JSON.stringify(lb.json.rows[0]));
  check("reyting: B markaz o'quvchisi yo'q", !lb.json.rows.some((r) => r.studentId === sB.id));
  check('reyting: davr (hafta/oy) ishlaydi', (await api(admin, 'GET', '/api/gamification/leaderboard?period=week')).status === 200 && (await api(admin, 'GET', '/api/gamification/leaderboard?period=month')).status === 200);
  { const t1 = await api(teacher, 'GET', `/api/gamification/leaderboard?groupId=${G1.id}`); const t2 = await api(teacher, 'GET', `/api/gamification/leaderboard?groupId=${G2.id}`); check("reyting: o'qituvchi o'z guruhi bo'yicha, boshqasiga 404", t1.status === 200 && t2.status === 404, JSON.stringify([t1.status, t1.json, t2.status])); }
  check("reyting: o'quvchi xodim endpointiga kira olmaydi (403)", (await api(s1, 'GET', '/api/gamification/leaderboard')).status === 403);
  const mm = await me(s1);
  check("o'quvchi: ismlar maskalangan, o'z o'rni bor", mm.top.length >= 1 && mm.top.every((t) => /^\S+( \S\.)?$/.test(t.name)) && mm.rank?.rank >= 1 && mm.top.some((t) => t.me), JSON.stringify(mm.top));
  const mp = await me(parent, `?studentId=${s1.id}`);
  check("ota-ona: farzandi ma'lumotini ko'radi, almashtira olmaydi", mp.points === (await sum('pointEntry', s1.id)) && mp.canConvert === false);
  check("ota-ona: boshqa o'quvchiga 404 (farzandiga qaytadi)", (await me(parent, `?studentId=${s2.id}`)).points === mp.points);
  check('xodim /me ga kira olmaydi (403)', (await api(admin, 'GET', '/api/gamification/me')).status === 403);

  // ---------- Invariantlar ----------
  const students = [s1, s2, s3, sOut];
  let neg2 = 0;
  for (const s of students) { if ((await sum('pointEntry', s.id)) < 0) neg2++; if ((await sum('coinEntry', s.id)) < 0) neg2++; }
  check("hech bir o'quvchida manfiy ball/tanga balansi yo'q", neg2 === 0);
  check('hech bir sovg\'ada manfiy miqdor yo\'q', (await prisma.rewardItem.count({ where: { centerId: cid, stock: { lt: 0 } } })) === 0);
  const redAll = await prisma.rewardRedemption.findMany({ where: { centerId: cid } });
  const spends = await prisma.coinEntry.count({ where: { centerId: cid, kind: 'REWARD_SPEND' } });
  const refunds = await prisma.coinEntry.count({ where: { centerId: cid, kind: 'REFUND' } });
  check("sarf/qaytarish yozuvlari so'rovlar bilan mos", spends === redAll.length && refunds === redAll.filter((r) => ['REJECTED', 'CANCELLED'].includes(r.status)).length, `spends=${spends} reds=${redAll.length} refunds=${refunds}`);
  check('audit yozuvlari bor', (await prisma.auditLog.count({ where: { centerId: cid, section: 'kpi' } })) >= 5);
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
