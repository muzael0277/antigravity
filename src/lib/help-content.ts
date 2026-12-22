/**
 * Yordam bo'limi va birinchi kirish yo'l-yo'rig'i matnlari (rolga qarab).
 *
 * Sof modul: bazaga tegmaydi, `@/` va '@prisma/client' importlari yo'q (testlari
 * `help-content.test.ts` da). Matnlar koddagi haqiqiy tugma va bo'lim nomlariga mos
 * yozilgan: tugma nomi o'zgarsa, shu yerda ham o'zgartiring.
 *
 * Video: maqolaga `videoUrl` (YouTube embed yoki boshqa havola) qo'shilsa, Yordam
 * sahifasida ko'rinadi. Hozircha bo'sh.
 */
import type { Action, Matrix, Section } from './access-core';

export type HelpRole =
  | 'ADMIN'
  | 'MANAGER'
  | 'RECEPTION'
  | 'MARKETER'
  | 'ACCOUNTANT'
  | 'TEACHER'
  | 'STUDENT'
  | 'PARENT';

export const STAFF_ROLES: HelpRole[] = ['MANAGER', 'RECEPTION', 'MARKETER', 'ACCOUNTANT'];
const ALL_ROLES: HelpRole[] = ['ADMIN', ...STAFF_ROLES, 'TEACHER', 'STUDENT', 'PARENT'];
const WORK_ROLES: HelpRole[] = ['ADMIN', ...STAFF_ROLES, 'TEACHER'];

export type Audience = 'owner' | 'staff' | 'teacher' | 'student' | 'parent';

export function audienceOf(role: string): Audience {
  if (role === 'ADMIN') return 'owner';
  if (role === 'TEACHER') return 'teacher';
  if (role === 'STUDENT') return 'student';
  if (role === 'PARENT') return 'parent';
  return 'staff';
}

export const HELP_CATEGORIES = [
  { key: 'start', label: 'Boshlash' },
  { key: 'people', label: "Jamoa va o'quvchilar" },
  { key: 'study', label: "O'quv jarayoni" },
  { key: 'money', label: 'Moliya va cheklar' },
  { key: 'telegram', label: 'Telegram va AI' },
  { key: 'account', label: 'Hisob va tarif' },
] as const;
export type HelpCategory = (typeof HELP_CATEGORIES)[number]['key'];

/** Bo'limga kirish talabi: [bo'lim, amal]. Bir nechta bo'lsa, bittasi yetarli. */
type Need = [Section, Action];

export interface HelpLink {
  href: string;
  label: string;
}

export interface HelpArticle {
  id: string;
  category: HelpCategory;
  title: string;
  summary: string;
  steps: string[];
  tips?: string[];
  link?: HelpLink;
  /** Kim ko'radi */
  roles: HelpRole[];
  /** Xodimlar uchun: rol matritsasida shu huquqlardan biri bo'lishi kerak */
  needs?: Need[];
  /** Ixtiyoriy video qo'llanma havolasi */
  videoUrl?: string;
}

export const HELP_ARTICLES: HelpArticle[] = [
  // ── Boshlash ──
  {
    id: 'register',
    category: 'start',
    title: "Ro'yxatdan o'tish va markaz ochish",
    summary: "Telegram orqali hisob yaratib, o'quv markazingizni bir necha daqiqada oching.",
    roles: ['ADMIN'],
    steps: [
      "Ro'yxatdan o'tish sahifasida «Telegram orqali ro'yxatdan o'tish» tugmasini bosing.",
      "Ochilgan botda «Start» ni bosing va bot so'rasa telefon raqamingizni yuboring.",
      "Saytga qayting: markaz nomi, markaz telefoni va manzilini kiriting.",
      "«Markazni yaratish va boshlash» ni bosing. Asosiy filial avtomatik ochiladi.",
    ],
    tips: [
      "Yangi markaz sinov muddatida Premium imkoniyatlari bilan ishlaydi. Muddat Sozlamalar → Tarif sahifasida ko'rinadi.",
    ],
  },
  {
    id: 'first-steps',
    category: 'start',
    title: 'Birinchi kun: nimadan boshlash kerak',
    summary: 'Markazni ishga tushirish uchun 5 ta asosiy qadam.',
    roles: ['ADMIN'],
    steps: [
      "Sozlamalar → «Markaz Telegram boti» bo'limida o'z botingizni ulang.",
      "Kurslar va Xonalar sahifasida kurslar (narxi bilan) va xonalarni qo'shing.",
      "Jamoa va Foydalanuvchilar sahifasida o'qituvchi va xodimlarni telefon raqami bilan qo'shing.",
      "Guruhlar va Jadval sahifasida guruh oching va o'quvchilarni guruhga qo'shing.",
      "Moliya va Kassa sahifasida birinchi to'lovni qabul qilib, chek chiqaring.",
    ],
    tips: ["Bu qadamlar ko'rsatma oynasida ham bor: yuqoridagi «Yo'l-yo'riqni qayta ko'rish» tugmasini bosing."],
  },
  {
    id: 'menu',
    category: 'start',
    title: "Menyuda nega hamma bo'lim ko'rinmaydi",
    summary: "Har bir xodim faqat o'z roliga ruxsat berilgan bo'limlarni ko'radi.",
    roles: [...STAFF_ROLES, 'TEACHER'],
    steps: [
      "Chap menyuda sizning rolingizga ochilgan bo'limlar ko'rinadi.",
      "Kerakli bo'lim yo'q bo'lsa, markaz egasidan huquq berishini so'rang.",
      "Rolingiz sahifaning yuqori o'ng burchagida yozilgan.",
    ],
  },
  {
    id: 'login',
    category: 'start',
    title: 'Saytga qanday kiriladi',
    summary: "Markazingiz bergan havola orqali Telegram bilan yoki telefon va parol bilan kiring.",
    roles: [...STAFF_ROLES, 'TEACHER', 'STUDENT', 'PARENT'],
    steps: [
      'Markazingiz yuborgan kirish havolasini oching.',
      "«Telegram orqali kirish» ni bosing, botda «Start» ni bosing.",
      "Bot so'rasa, telefon raqamingizni yuboring. Sayt o'zi ochiladi.",
      'Yoki kirish sahifasida telefon raqam va parolingizni kiriting.',
    ],
    tips: [
      "«Ro'yxatdan o'tmagansiz» degan xabar chiqsa, markaz sizni hali qo'shmagan yoki boshqa raqam bilan qo'shgan. Markazga murojaat qiling.",
    ],
  },

  // ── Jamoa va o'quvchilar ──
  {
    id: 'add-people',
    category: 'people',
    title: "Xodim, o'qituvchi va o'quvchi qo'shish",
    summary: "Har bir odam telefon raqami bilan qo'shiladi, keyin u Telegram orqali kira oladi.",
    roles: ['ADMIN', ...STAFF_ROLES],
    needs: [
      ['staff', 'create'],
      ['students', 'create'],
    ],
    steps: [
      'Jamoa va Foydalanuvchilar sahifasini oching.',
      "«Yangi foydalanuvchi» tugmasini bosing.",
      'Ism va familiya, telefon raqam (+998...), rol va filialni tanlang.',
      "Kamida 6 belgili parol yozing va «Saqlash» ni bosing.",
    ],
    tips: [
      "Telefon raqam odamning Telegram'idagi raqam bilan bir xil bo'lsin, aks holda Telegram orqali kira olmaydi.",
      "Ko'p odamni Excel (.xlsx) fayl orqali ham qo'shish mumkin.",
    ],
    link: { href: '/dashboard/users', label: 'Jamoa va Foydalanuvchilar' },
  },
  {
    id: 'parent-link',
    category: 'people',
    title: "Ota-onani farzandiga bog'lash",
    summary: "Bog'langan ota-ona farzandining davomati, baholari va to'lovlarini ko'radi.",
    roles: ['ADMIN', ...STAFF_ROLES],
    needs: [['students', 'edit']],
    steps: [
      "Avval ota-onani «Ota-ona» roli bilan, farzandni «O'quvchi» roli bilan qo'shing.",
      "Jamoa va Foydalanuvchilar sahifasida «Ota-ona va O'quvchini bog'lash» qismini toping.",
      "Ota-ona va farzandni tanlab, bog'lang.",
    ],
    link: { href: '/dashboard/users', label: 'Jamoa va Foydalanuvchilar' },
  },
  {
    id: 'login-link',
    category: 'people',
    title: "Xodim va o'quvchilarga kirish havolasini yuborish",
    summary: 'Ular saytga sizning markaz botingiz orqali kiradi.',
    roles: ['ADMIN'],
    steps: [
      'Avval markaz botini ulang (Sozlamalar → Markaz Telegram boti).',
      "Shu bo'limda «Xodimlar va o'quvchilar uchun kirish havolasi» chiqadi.",
      "Havolani nusxalab, xodim va o'quvchilaringizga yuboring.",
      "Ular havolani ochib, «Telegram orqali kirish» ni bosadi va telefon raqamini yuboradi.",
    ],
    tips: ["Havolani yuborishdan oldin odamni CRM'ga telefon raqami bilan qo'shing."],
    link: { href: '/dashboard/settings', label: 'Sozlamalar' },
  },
  {
    id: 'roles',
    category: 'people',
    title: 'Rollar va huquqlarni sozlash',
    summary: "Har bir rol qaysi bo'limni ko'rishi va o'zgartirishini o'zingiz belgilaysiz.",
    roles: ['ADMIN'],
    steps: [
      "Sozlamalar → «Rollar» havolasini oching.",
      "Kerakli rol uchun bo'limlar bo'yicha Ko'rish, Qo'shish, Tahrirlash, Arxivlash belgilang.",
      'Kerak bo\'lsa maxsus rol yarating va uni xodimga biriktiring.',
    ],
    link: { href: '/dashboard/settings/roles', label: 'Rollar' },
  },
  {
    id: 'leads',
    category: 'people',
    title: 'Lidlar (yangi murojaatlar) bilan ishlash',
    summary: "Qo'ng'iroq qilgan yoki yozgan har bir odamni yo'qotmaslik uchun.",
    roles: ['ADMIN', ...STAFF_ROLES],
    needs: [['leads', 'view']],
    steps: [
      "Lidlar sahifasida yangi murojaatni kiriting: ism, telefon, qiziqqan kursi, manba.",
      "Lidni bosqichma-bosqich suring: Yangi → Bog'lanildi → Sinov darsi → O'quvchi bo'ldi yoki Rad etildi.",
      'Izohga kelishuvni yozib qo\'ying, keyin qidiruvdan topasiz.',
    ],
    link: { href: '/dashboard/leads', label: 'Lidlar' },
  },
  {
    id: 'trials',
    category: 'people',
    title: "Sinov darslari va o'quvchiga aylantirish",
    summary: "Sinov darsiga yozilgan lidlar, davomat natijasi va dublikatsiz o'quvchiga aylantirish.",
    roles: ['ADMIN', ...STAFF_ROLES],
    needs: [['leads', 'view']],
    steps: [
      "Sinov darslari sahifasida «Sinov darsiga yozish» ni bosing yoki Lidlar sahifasidagi lid kartasidan vaqt va guruhni belgilang.",
      "Dars o'tgach «Natija» tugmasi orqali Qatnashdi yoki Kelmadi deb belgilang va izoh hamda keyingi bog'lanish vaqtini kiriting.",
      "Mijoz o'qishga rozi bo'lsa «Aylantirish» ni bosing: tizim dublikat hisob yaratmasdan o'quvchi kodini va bir martalik parolni beradi.",
    ],
    link: { href: '/dashboard/trials', label: 'Sinov darslari' },
  },

  {
    id: 'analytics',
    category: 'people',
    title: 'Tahlil markazi (statistika va hisobotlar)',
    summary: "Markaz holatini davr va filial bo'yicha ko'rish: o'quvchilar, moliya, sotuv, ta'lim, jadval.",
    roles: ['ADMIN', 'MANAGER', 'RECEPTION', 'MARKETER', 'ACCOUNTANT'],
    needs: [['students', 'view']],
    steps: [
      "Tahlil markazida kerakli bo'limni (tab) tanlang. Faqat ruxsatingiz bor bo'limlar ko'rinadi.",
      "Yuqoridan davrni (bugun, shu oy, maxsus oraliq) va filialni tanlang. Har ko'rsatkichda oldingi davr bilan taqqoslash bor.",
      "Ko'rsatkichni bossangiz, aynan shu hisobga kirgan yozuvlar ro'yxati ochiladi. Ko'rsatkich va ro'yxat jami doim mos keladi.",
    ],
    link: { href: '/dashboard/analytics', label: 'Tahlil markazi' },
  },

  {
    id: 'reports',
    category: 'people',
    title: 'Hisobotlar markazi',
    summary: "24 ta tayyor hisobot: lidlar, o'quvchilar, davomat, moliya, qarzlar, xabarlar, faollik. Excel va chop etish.",
    roles: ['ADMIN', 'MANAGER', 'RECEPTION', 'MARKETER', 'ACCOUNTANT'],
    needs: [['students', 'view']],
    steps: [
      "Hisobotlar bo'limida kerakli hisobotni tanlang. Faqat ruxsatingiz bor hisobotlar ko'rinadi.",
      "Davr va filtrlarni (filial, kurs, guruh, o'qituvchi, menejer) tanlang; jadval va jami yig'indilar yangilanadi.",
      "«Excel» yoki «Chop etish» tugmasi bilan hisobotni saqlang. Juda katta hisobotlar 5000 qatorgacha ko'rsatiladi.",
    ],
    link: { href: '/dashboard/reports', label: 'Hisobotlar' },
  },

  {
    id: 'exam-results',
    category: 'study',
    title: "Imtihon natijalari (ko'p mezonli)",
    summary: "IELTS yoki matematika kabi oflayn imtihonlar: mezonlar, ballar, reyting, Excel va ota-onaga xabar.",
    roles: ['ADMIN', 'MANAGER', 'TEACHER'],
    needs: [['tests', 'view']],
    steps: [
      "«Yangi imtihon» da nom, sana, guruh va o'tish bali (%) ni kiriting; mezonlarni (masalan Listening, Reading) maksimal ball va vazni bilan qo'shing yoki IELTS/Matematika shablonini tanlang.",
      "Jadvalda har o'quvchining ballarini kiriting va «Saqlash» ni bosing. Foiz, o'tdi/o'tmadi va reyting avtomatik hisoblanadi; barcha mezon kiritilmaguncha natija «To'liq emas».",
      "Excel shablonini yuklab, to'ldirib qayta yuklashingiz mumkin. «Ota-onaga xabar» to'liq natijalarni Telegram orqali yuboradi (bir marta).",
    ],
    link: { href: '/dashboard/exam-results', label: 'Imtihon natijalari' },
  },

  {
    id: 'staff-tasks',
    category: 'study',
    title: 'Xodim vazifalari (Kanban)',
    summary: "Xodimlar uchun vazifalar: mas'ul, muddat, ustuvorlik, izoh, fayl va takrorlanish. O'quvchi uy vazifalaridan alohida.",
    roles: ['ADMIN', ...STAFF_ROLES],
    needs: [],
    steps: [
      "«Yangi vazifa» da nom, mas'ul, muddat va ustuvorlikni kiriting; kerak bo'lsa ishtirokchi, guruh, o'quvchi (qarzdor) yoki lidni bog'lang.",
      "Kartani ustunlar orasida sudrang yoki oynada holatni o'zgartiring: Bajarilishi kerak → Jarayonda → Kutilmoqda → Bajarildi. Takrorlanuvchi vazifa bajarilganda keyingisi avtomatik yaratiladi.",
      "Muddati yaqin va o'tgan vazifalar uchun mas'ulga Telegram eslatma yuboriladi. Bajarilgan vazifalar KPI sahifasida xodim ko'rsatkichiga qo'shiladi.",
    ],
    link: { href: '/dashboard/tasks', label: 'Xodim vazifalari' },
  },

  {
    id: 'rewards',
    category: 'study',
    title: "Ball, tanga va sovg'alar",
    summary: "O'quvchilarni rag'batlantirish: ball → tanga → sovg'a. Ball qo'lda yoki ommaviy beriladi, nishonlar jami ball bo'yicha avtomatik.",
    roles: ['ADMIN', ...STAFF_ROLES, 'TEACHER', 'STUDENT', 'PARENT'],
    needs: [],
    steps: [
      "Xodim: «Ball berish» bo'limida o'quvchilarni tanlab ball bering (o'qituvchi faqat o'z guruhi o'quvchilariga, manfiy ball bera olmaydi). Rahbar «Sovg'alar», «So'rovlar», «Nishonlar» va almashtirish kursini boshqaradi.",
      "O'quvchi: ballni tangaga almashtiradi va sovg'a so'raydi — tanga darhol ushlab qolinadi. Rad etilsa yoki bekor qilinsa tanga bir marta qaytariladi.",
      "Reytingda boshqa o'quvchilarning ismi qisqartirib ko'rsatiladi. Ota-ona farzandining ball va so'rovlarini faqat ko'radi.",
    ],
    link: { href: '/dashboard/rewards', label: "Ball va sovg'alar" },
  },

  {
    id: 'library',
    category: 'study',
    title: 'Kutubxona: kitob, nusxa, berish va qaytarish',
    summary: "Kitoblar katalogi, har nusxaga QR kod (KT-000001), o'quvchiga berish, qaytarish muddati, kechikish va eslatma. Berilgan nusxa ikki marta berilmaydi.",
    roles: ['ADMIN', ...STAFF_ROLES, 'TEACHER', 'STUDENT', 'PARENT'],
    needs: [],
    steps: [
      "Qabulxona/rahbar: «Katalog» da kitob qo'shing (nom, muallif, ISBN, kategoriya, filial va nusxalar soni). Har nusxaga avtomatik KT-… kod beriladi; «QR yorliqlar» tugmasi bilan chop eting va kitobga yopishtiring.",
      "«Qarzlar» da nusxa kodini (skaner yoki qo'lda) va o'quvchini tanlab «Berish» bosing. Muddat sozlamadagi kun (standart 14), bir o'quvchiga standart 3 tagacha kitob. Qaytarishda kodni skanerlang yoki ro'yxatdan «Qaytarildi» bosing; muddatni 2 martagacha uzaytirish mumkin.",
      "Muddatidan 1 kun oldin, muddat kuni va kechikkanda o'quvchi va ota-onasiga Telegram eslatma boradi. O'quvchi o'z kitoblari, tarixi va katalogni «Kutubxona» sahifasida ko'radi.",
    ],
    link: { href: '/dashboard/library', label: 'Kutubxona' },
  },

  {
    id: 'comm-automation',
    category: 'study',
    title: 'Xabar avtomatizatsiyasi: hodisalar, jim soatlar, qayta yuborish',
    summary: "13 ta avtomatik xabar hodisasi, oldindan ko'rish, jim soatlar va xato xabarlarni qayta yuborish.",
    roles: ['ADMIN', 'MANAGER'],
    needs: [],
    steps: [
      "«Xabarlar» → «Avtomatik»: har hodisa (ro'yxatdan o'tish, to'lov, qarz, yaqinlashayotgan to'lov, guruh tugashi, sinov darsi, kechikish, imtihon natijasi, yangi vazifa, jadval o'zgarishi va h.k.) uchun kanalni (SMS/Telegram), qabul qiluvchini va matnni sozlang.",
      "«Ko'rib chiqish» namunaviy matn, SMS qismlari soni va bugun yuboriladigan taxminiy xabarlar sonini ko'rsatadi; hech narsa yuborilmaydi.",
      "«Jim soatlar»: shu oraliqda avtomatik xabarlar navbatga tushadi. Ular jim soat tugashi bilan emas, keyingi avtomatik xabarda, kunlik tekshiruvda (taxminan 08:00–10:00) yoki «Xabarlar» sahifasi ochilganda yuboriladi. 3 kundan ortiq kutgan xabar yuborilmaydi.",
      "«Tarix»: xato xabarni «Qayta yuborish» bilan (eng ko'pi 3 urinish) yoki «Xatolarni qayta yuborish» bilan jamlab yuboring. Telefon yo'q yoki Telegram ulanmagan xatolar qayta yuborilmaydi.",
    ],
    link: { href: '/dashboard/messages', label: 'Xabarlar' },
  },
  {
    id: 'archive',
    category: 'study',
    title: 'Markaziy arxiv: tiklash, sabablar, tizim holati',
    summary: "Arxivlangan o'quvchi, guruh, xodim, lid, rol, vazifa va o'chirilgan kurs, filial, SMS shablonni bir joydan tiklash.",
    roles: ['ADMIN'],
    needs: [],
    steps: [
      "«Arxiv» → «Arxiv» bo'limida tur bo'yicha filtrlang va «Tiklash» ni bosing. O'chirilgan kurs, filial va SMS shablon avvalgi ma'lumotlari bilan, o'sha identifikator bilan qaytadi. Nomi band bo'lsa tizim tiklashni rad etadi va sababini aytadi.",
      "To'lov, qaytarish va hisoblar arxivga tushmaydi va o'chirilmaydi: ular bekor qilish yoki qaytarish orqali, tarixi saqlangan holda yuritiladi.",
      "«Sabablar» bo'limida o'quvchi ketish va guruhdan chiqarish sabablari ro'yxatini sozlang: o'quvchini arxivlash va guruhdan chiqarish oynalarida tayyor tugma sifatida chiqadi. Sabab o'chirib qo'yilsa, eski yozuvlar o'zgarmaydi.",
      "«Tizim holati»: xotira hajmi, fon vazifalari tarixi, integratsiyalar (Telegram, SMS, CRON_SECRET) va oxirgi 7 kundagi xabar yetkazish holati, xatolar bilan.",
    ],
    link: { href: '/dashboard/archive', label: 'Arxiv' },
  },
  {
    id: 'documents',
    category: 'study',
    title: 'Hujjatlar: sertifikat, diplom, kartalar, oferta, davomat varag‘i',
    summary: "Shablon bo'yicha hujjat yaratish: logo, QR, ketma-ket raqam, ko'rish va chop etish (PDF — chop etish oynasidan). Chek 58/80 mm yoki A5/A4.",
    roles: ['ADMIN', ...STAFF_ROLES],
    needs: [],
    steps: [
      "«Hujjatlar» → «Yaratish»: hujjat turini, o'quvchini (yoki guruh/ota-onani) tanlang, kerakli maydonlarni to'ldiring, «Ko'rish» bilan namunani tekshiring, so'ng «Chop etish / PDF» bosing. Chop etilganda hujjatga ketma-ket raqam beriladi (masalan CERT-2026-000012).",
      "QR kod hujjat haqiqiyligini tekshiradi: sahifada faqat hujjat turi, raqam, sana va qisqartirilgan ism ko'rinadi — telefon, ID va manzil QR da yo'q. Hujjatni «Tarix» da qayta chop etish yoki (rahbar) bekor qilish mumkin; bekor qilingan hujjat QR da «bekor» deb chiqadi.",
      "Rahbar «Shablonlar» da matn, rang, qog'oz o'lchami, logo va direktor ismini sozlaydi. Ota-ona kirish kartasi chop etilganda ota-onaga yangi parol beriladi va faqat shu kartada ko'rinadi. Chek o'lchami (58/80 mm, A5, A4) shu kompyuter uchun saqlanadi.",
    ],
    link: { href: '/dashboard/documents', label: 'Hujjatlar' },
  },

  // ── O'quv jarayoni ──
  {
    id: 'courses',
    category: 'study',
    title: "Kurs va xona qo'shish",
    summary: "Kurs narxi guruh va o'quvchi hisobining asosi bo'ladi.",
    roles: ['ADMIN', ...STAFF_ROLES],
    needs: [['courses', 'create']],
    steps: [
      'Kurslar va Xonalar sahifasini oching.',
      "Kurs nomini va narxini kiriting: oylik, har dars uchun yoki darslar paketi.",
      "Xona nomi va sig'imini qo'shing (masalan 101-xona).",
    ],
    link: { href: '/dashboard/courses', label: 'Kurslar va Xonalar' },
  },
  {
    id: 'groups',
    category: 'study',
    title: "Guruh ochish va o'quvchi qo'shish",
    summary: "Guruhda o'qituvchi, xona, dars kunlari va vaqti belgilanadi.",
    roles: ['ADMIN', ...STAFF_ROLES],
    needs: [
      ['groups', 'create'],
      ['groups', 'edit'],
    ],
    steps: [
      "Guruhlar va Jadval sahifasida «Yangi guruh» ni bosing.",
      "Guruh nomi, kurs, o'qituvchi, xona, dars kunlari va vaqtini tanlang.",
      "«Guruh yaratish» ni bosing.",
      "Guruh kartasida «O'quvchi tanlang...» dan o'quvchini va boshlash sanasini tanlab, «Qo'shish» ni bosing.",
    ],
    tips: [
      "Oylik narx o'quvchi qo'shilgan kundan boshlab proporsional hisoblanadi.",
      "O'quvchini boshqa guruhga o'tkazish yoki guruhdan chiqarish ham shu kartada.",
    ],
    link: { href: '/dashboard/groups', label: 'Guruhlar va Jadval' },
  },
  {
    id: 'attendance',
    category: 'study',
    title: "Davomat va baho qo'yish",
    summary: 'Har dars uchun davomat, baho, mavzu va uy vazifasi.',
    roles: ['ADMIN', ...STAFF_ROLES, 'TEACHER'],
    needs: [['attendance', 'create']],
    steps: [
      'Davomat va Baholar sahifasida guruhni va dars sanasini tanlang.',
      "Har bir o'quvchiga Keldi, Kechikdi yoki Kelmadi belgilang va baho qo'ying.",
      'Bugungi mavzu va keyingi darsga uy vazifasini yozing.',
      "«Darsni saqlash» ni bosing.",
    ],
    tips: ["O'quvchi kelmasa yoki kechiksa, Telegram'i ulangan o'quvchi va ota-onaga xabar boradi."],
    link: { href: '/dashboard/attendance', label: 'Davomat va Baholar' },
  },
  {
    id: 'assignments',
    category: 'study',
    title: 'Vazifa va onlayn test berish',
    summary: "Guruhga uy vazifasi yoki onlayn test yarating, natijalarni ko'ring.",
    roles: ['ADMIN', ...STAFF_ROLES, 'TEACHER'],
    needs: [['tests', 'create']],
    steps: [
      'Vazifalar va Testlar sahifasini oching.',
      'Yangi vazifa yoki test yarating va guruhni tanlang.',
      "O'quvchilar o'z kabinetida bajaradi, natijalar shu sahifada ko'rinadi.",
    ],
    link: { href: '/dashboard/assignments', label: 'Vazifalar va Testlar' },
  },
  {
    id: 'teacher-home',
    category: 'study',
    title: "O'qituvchi kabineti",
    summary: 'Guruhlaringiz, bugungi darslar va ish haqingiz bir joyda.',
    roles: ['TEACHER'],
    steps: [
      "Bosh sahifada «Mening guruhlarim» va bugungi davomat holati ko'rinadi.",
      'Davomat va Baholar sahifasida dars natijalarini kiriting.',
      "Ish haqi sahifasida oylik hisob-kitobingizni ko'rasiz.",
    ],
  },
  {
    id: 'student-portal',
    category: 'study',
    title: 'Mening darslarim',
    summary: 'Dars jadvali, davomat, baholar, vazifalar va balansingiz.',
    roles: ['STUDENT'],
    steps: [
      "Menyudan «Mening darslarim» ni oching.",
      "Dars jadvali, qatnashgan darslar va o'rtacha bahoingizni ko'ring.",
      "Balans manfiy bo'lsa, qarzingiz bor: markazga to'lov qiling.",
      'Vazifalar va Testlar bo\'limida berilgan vazifalarni bajaring.',
    ],
    link: { href: '/dashboard/student', label: 'Mening darslarim' },
  },
  {
    id: 'parent-portal',
    category: 'study',
    title: 'Farzandim nazorati',
    summary: "Farzandingizning davomati, baholari va to'lovlari.",
    roles: ['PARENT'],
    steps: [
      "Menyudan «Farzandim nazorati» ni oching.",
      "Farzandingizning guruhlari, davomati, baholari va balansini ko'ring.",
      "Farzandingiz ko'rinmasa, markazdan sizni unga bog'lashini so'rang.",
    ],
    tips: ["Telegram'ni ulasangiz, dars qoldirilganda va to'lov qilinganda xabar olasiz."],
    link: { href: '/dashboard/parent', label: 'Farzandim nazorati' },
  },

  // ── Moliya ──
  {
    id: 'payment',
    category: 'money',
    title: "To'lov qabul qilish va chek chiqarish",
    summary: "To'lov saqlanishi bilan chek bazada saqlanadi va printerga chiqadi.",
    roles: ['ADMIN', ...STAFF_ROLES],
    needs: [['finance', 'create']],
    steps: [
      "Moliya va Kassa sahifasida «To'lov qabul qilish» ni bosing.",
      "O'quvchini, summani va to'lov usulini (Naqd, Karta, Payme, Click) tanlang, kerak bo'lsa chegirma va izoh yozing.",
      "«To'lovni saqlash» ni bosing. Chek avtomatik chop etiladi.",
      "Chekni qayta chiqarish uchun to'lov qatoridagi printer belgisini bosing yoki «Cheklar» bo'limini oching.",
    ],
    tips: [
      "«Cheklar» bo'limida «To'lovdan keyin chek avtomatik chiqsin (shu kompyuterda)» belgisini yoqish yoki o'chirish mumkin.",
    ],
    link: { href: '/dashboard/finance', label: 'Moliya va Kassa' },
  },
  {
    id: 'printer',
    category: 'money',
    title: 'Xprinter (80 mm) ni sozlash',
    summary: 'Chek chop etish oynasisiz, darhol chiqishi uchun.',
    roles: ['ADMIN', ...STAFF_ROLES],
    needs: [['finance', 'create']],
    steps: [
      "Windows'da Xprinter drayverini o'rnating va uni asosiy printer (Default) qiling. Qog'oz: 80 mm.",
      "Chrome yorlig'ini nusxalab, Xususiyatlar → Obyekt qatori oxiriga bo'sh joy bilan --kiosk-printing qo'shing.",
      'Barcha Chrome oynalarini yopib, CRM\'ni shu yorliq orqali oching.',
    ],
    tips: ["Bu sozlamasiz ham ishlaydi, faqat har safar chop etish oynasida Enter bosish kerak bo'ladi."],
    link: { href: '/dashboard/finance', label: 'Moliya va Kassa' },
  },
  {
    id: 'debtors',
    category: 'money',
    title: "Qarzdorlar va oylik to'lovni hisoblash",
    summary: "Kim qancha qarz ekanini bir sahifada ko'ring.",
    roles: ['ADMIN', ...STAFF_ROLES],
    needs: [['debtors', 'view']],
    steps: [
      "Moliya va Kassa sahifasida «Muddati kelganlarni hisoblash» ni bosing. Qayta bosilsa ham ikki marta hisoblamaydi.",
      "Qarzdorlar sahifasida qarz summasi, oxirgi to'lov va telefon ko'rinadi.",
      "Guruh yoki o'qituvchi bo'yicha saralang, holat va izoh yozing.",
    ],
    link: { href: '/dashboard/debtors', label: 'Qarzdorlar' },
  },
  {
    id: 'salaries',
    category: 'money',
    title: 'Ish haqi',
    summary: "O'qituvchi stavkalari va oylik vedomost.",
    roles: ['ADMIN', ...STAFF_ROLES, 'TEACHER'],
    needs: [['salaries', 'view']],
    steps: [
      'Ish haqi sahifasida oyni tanlang.',
      "Har bir xodim uchun hisoblangan, to'langan va qoldiq summa ko'rinadi.",
      "Stavka belgilanmagan bo'lsa, avval stavka qo'shing.",
    ],
    tips: ["O'qituvchi faqat o'z ish haqini ko'radi."],
    link: { href: '/dashboard/salaries', label: 'Ish haqi' },
  },

  // ── Telegram va AI ──
  {
    id: 'center-bot',
    category: 'telegram',
    title: 'Markaz Telegram botini ulash',
    summary: "Xodim, o'quvchi va ota-onalar sizning botingiz orqali kiradi va xabar oladi.",
    roles: ['ADMIN'],
    steps: [
      "Telegram'da @BotFather ni oching va /newbot yuboring.",
      "Bot nomini va username'ni kiriting (username «bot» bilan tugaydi).",
      'BotFather bergan tokenni nusxalang.',
      "Sozlamalar → «Markaz Telegram boti» bo'limiga tokenni joylang va «Botni ulash» ni bosing.",
      "Keyin «Mening Telegramim» bo'limida «Telegramni ulash» ni bosing.",
    ],
    tips: ['Tokenni hech kimga yubormang: u botning kaliti.'],
    link: { href: '/dashboard/settings', label: 'Sozlamalar' },
  },
  {
    id: 'my-telegram',
    category: 'telegram',
    title: "O'z Telegramingizni ulash",
    summary: "Davomat, to'lov, vazifa va buyruqlar haqida botdan xabar olasiz.",
    roles: ALL_ROLES,
    steps: [
      "Sozlamalar → «Mening Telegramim» bo'limini oching.",
      "«Telegramni ulash» ni bosing.",
      "Ochilgan botda «Start» ni bosing.",
    ],
    tips: ["Tugma ko'rinmasa, markaz hali bot ulamagan. Markaz egasiga ayting."],
    link: { href: '/dashboard/settings', label: 'Sozlamalar' },
  },
  {
    id: 'ai-agent',
    category: 'telegram',
    title: 'AI agent: mijozlarga avtomatik javob',
    summary: "Bot, Instagram va Facebook'ga yozganlarga AI markaz ma'lumoti bilan javob beradi.",
    roles: ['ADMIN'],
    steps: [
      "Menyudan «AI agent» sahifasini oching.",
      "Qaysi chatlarga AI javob berishini tanlang, kerak bo'lsa pauza qiling.",
      "Instagram va Facebook uchun Sozlamalar → «Ijtimoiy tarmoqlar (AI agent)» bo'limida kalitlarni kiriting.",
    ],
    tips: ["AI mijozga faqat ochiq ma'lumotni aytadi: kurslar, filiallar, jadval. Shaxsiy ma'lumot bermaydi."],
    link: { href: '/dashboard/ai-agent', label: 'AI agent' },
  },
  {
    id: 'ai-assistant',
    category: 'telegram',
    title: 'AI yordamchi',
    summary: "Ekranning pastki burchagidagi tugma orqali savol bering.",
    roles: WORK_ROLES,
    needs: [['ai', 'view']],
    steps: [
      "Ekranning pastki o'ng burchagidagi AI tugmasini bosing.",
      "Savolingizni oddiy so'z bilan yozing, masalan: «Bugun kimlar qarzdor?».",
    ],
  },

  // ── Hisob va tarif ──
  {
    id: 'plan',
    category: 'account',
    title: 'Tarifni tanlash va uzaytirish',
    summary: "Hozirgi tarif, cheklovlar va to'lov muddati.",
    roles: ['ADMIN'],
    steps: [
      "Sozlamalar → «Tarif, cheklovlar va to'lov» ni oching.",
      "Hozirgi tarif va o'quvchi, xodim, filial, guruh cheklovlarini ko'ring.",
      "Muddatni tanlang (1, 3, 6 yoki 12 oy) va kerakli tarifda «Tanlash» ni bosing.",
      "So'rov yuboriladi. To'lov qilganingizdan keyin tarif yoqiladi.",
    ],
    tips: ['6 va 12 oyga olinganda chegirma bor.'],
    link: { href: '/dashboard/settings/plan', label: 'Tarif' },
  },
  {
    id: 'profile',
    category: 'account',
    title: "Profil va parolni o'zgartirish",
    summary: 'Ism, telefon, email va parol.',
    roles: ALL_ROLES,
    steps: [
      "Sozlamalar → «Mening profilim» da ma'lumotlaringizni yangilang.",
      "«Parolni o'zgartirish» da joriy va yangi parolni kiriting.",
    ],
    link: { href: '/dashboard/settings', label: 'Sozlamalar' },
  },
];

// ── Birinchi kirish ko'rsatmasi ──

export interface TourStep {
  title: string;
  body: string;
  link?: HelpLink;
  needs?: Need[];
}

const HELP_STEP: TourStep = {
  title: "Savol tug'ilsa: Yordam bo'limi",
  body: "Menyudagi «Yordam» bo'limida har bir ish qadamma-qadam yozilgan. Bu ko'rsatmani ham o'sha yerdan qayta ochasiz.",
  link: { href: '/dashboard/help', label: 'Yordamni ochish' },
};

const TELEGRAM_STEP: TourStep = {
  title: "Telegram'ingizni ulang",
  body: "Sozlamalar → «Mening Telegramim» → «Telegramni ulash». Shunda muhim xabarlar botdan keladi.",
  link: { href: '/dashboard/settings', label: 'Sozlamalarni ochish' },
};

export const TOURS: Record<Audience, TourStep[]> = {
  owner: [
    {
      title: 'EXXO CRM ga xush kelibsiz!',
      body: "Markazingizni ishga tushirish uchun 4 ta qadam bor. Har birini hozir yoki keyinroq qilishingiz mumkin.",
    },
    {
      title: '1. Markaz botini ulang',
      body: "@BotFather'da bot yarating va tokenni Sozlamalar → «Markaz Telegram boti» ga joylang. Xodim va o'quvchilar shu bot orqali kiradi.",
      link: { href: '/dashboard/settings', label: 'Sozlamalarni ochish' },
    },
    {
      title: '2. Kurs va guruh oching',
      body: "Avval Kurslar va Xonalar sahifasida kurs narxini kiriting, keyin Guruhlar sahifasida guruh oching.",
      link: { href: '/dashboard/courses', label: 'Kurslarni ochish' },
    },
    {
      title: "3. Jamoa va o'quvchilarni qo'shing",
      body: "Har bir odamni telefon raqami bilan qo'shing. Keyin Sozlamalardagi kirish havolasini ularga yuboring.",
      link: { href: '/dashboard/users', label: 'Jamoani ochish' },
    },
    {
      title: "4. To'lov qabul qiling",
      body: "Moliya va Kassa → «To'lov qabul qilish». Chek avtomatik chiqadi va «Cheklar» bo'limida saqlanadi.",
      link: { href: '/dashboard/finance', label: 'Moliyani ochish' },
    },
    HELP_STEP,
  ],
  staff: [
    {
      title: 'EXXO CRM ga xush kelibsiz!',
      body: "Chap menyuda faqat sizning ishingizga kerak bo'limlar ko'rinadi. Qisqacha tanishib chiqamiz.",
    },
    TELEGRAM_STEP,
    {
      title: 'Yangi murojaatlar',
      body: "Lidlar sahifasida har bir qo'ng'iroq qilgan va yozgan odamni kiriting, bosqichma-bosqich o'quvchiga aylantiring.",
      link: { href: '/dashboard/leads', label: 'Lidlarni ochish' },
      needs: [['leads', 'view']],
    },
    {
      title: "To'lov va chek",
      body: "Moliya va Kassa → «To'lov qabul qilish». Saqlashingiz bilan chek chiqadi.",
      link: { href: '/dashboard/finance', label: 'Moliyani ochish' },
      needs: [['finance', 'create']],
    },
    {
      title: 'Guruhlar',
      body: "Guruhlar sahifasida o'quvchini guruhga qo'shasiz, boshqa guruhga o'tkazasiz yoki chiqarasiz.",
      link: { href: '/dashboard/groups', label: 'Guruhlarni ochish' },
      needs: [['groups', 'edit']],
    },
    HELP_STEP,
  ],
  teacher: [
    {
      title: 'Xush kelibsiz, ustoz!',
      body: "Bosh sahifada guruhlaringiz va bugungi darslar ko'rinadi.",
    },
    {
      title: 'Davomat va baho',
      body: "Har darsdan keyin Davomat va Baholar sahifasida guruhni tanlab, davomat, baho, mavzu va uy vazifasini kiriting.",
      link: { href: '/dashboard/attendance', label: 'Davomatni ochish' },
      needs: [['attendance', 'create']],
    },
    TELEGRAM_STEP,
    HELP_STEP,
  ],
  student: [
    {
      title: 'Xush kelibsiz!',
      body: "Bu yerda darslaringiz, davomatingiz, baholaringiz va vazifalaringizni ko'rasiz.",
    },
    {
      title: 'Mening darslarim',
      body: "Dars jadvali, baholar va balans shu bo'limda.",
      link: { href: '/dashboard/student', label: 'Ochish' },
    },
    TELEGRAM_STEP,
    HELP_STEP,
  ],
  parent: [
    {
      title: 'Xush kelibsiz!',
      body: "Bu yerda farzandingizning davomati, baholari va to'lovlarini kuzatasiz.",
    },
    {
      title: 'Farzandim nazorati',
      body: "Menyudagi shu bo'limda hammasi bir joyda. Farzandingiz ko'rinmasa, markazdan bog'lashini so'rang.",
      link: { href: '/dashboard/parent', label: 'Ochish' },
    },
    TELEGRAM_STEP,
    HELP_STEP,
  ],
};

// ── Tanlash funksiyalari ──

function allowsAny(matrix: Matrix | null | undefined, needs: Need[] | undefined): boolean {
  if (!needs || needs.length === 0) return true;
  if (!matrix) return false;
  return needs.some(([section, action]) => matrix[section]?.includes(action) ?? false);
}

/** Foydalanuvchi ko'radigan maqolalar: roli mos va (xodim bo'lsa) huquqi bor */
export function articlesFor(role: string, matrix: Matrix | null | undefined): HelpArticle[] {
  return HELP_ARTICLES.filter((a) => {
    if (!a.roles.includes(role as HelpRole)) return false;
    if (role === 'ADMIN') return true;
    return allowsAny(matrix, a.needs);
  });
}

/** Birinchi kirish ko'rsatmasi qadamlari (huquqi yo'q qadamlar tushib qoladi) */
export function tourFor(role: string, matrix: Matrix | null | undefined): TourStep[] {
  const steps = TOURS[audienceOf(role)];
  if (role === 'ADMIN') return steps;
  return steps.filter((s) => allowsAny(matrix, s.needs));
}

function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’ʻʼ`´]/g, "'")
    .replace(/[«»"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Maqolani qidirish: sarlavha, qisqa izoh, qadam va maslahatlarda (har bir so'z bo'lishi kerak) */
export function searchArticles(list: HelpArticle[], query: string): HelpArticle[] {
  const q = normalize(query);
  if (!q) return list;
  const words = q.split(' ').filter(Boolean);
  return list.filter((a) => {
    const text = normalize([a.title, a.summary, ...a.steps, ...(a.tips ?? [])].join(' '));
    return words.every((w) => text.includes(w));
  });
}

/** Ko'rsatma ko'rilganini eslab qolish kaliti (har bir foydalanuvchi uchun alohida) */
export const TOUR_VERSION = 1;
export function tourStorageKey(userId: string): string {
  return `lx_tour_v${TOUR_VERSION}:${userId}`;
}

/** Yordam sahifasidan ko'rsatmani qayta ochish hodisasi */
export const OPEN_TOUR_EVENT = 'lx:open-tour';
