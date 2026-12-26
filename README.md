# EXXO CRM — o'quv markazlari uchun CRM + LMS platformasi

Bir nechta o'quv markazi bitta platformada ishlaydi (multi-tenant). Har bir markaz
ma'lumotlari `center_id` bo'yicha to'liq ajratilgan.

## Imkoniyatlar

- **Filiallar, kurslar, xonalar, guruhlar** va dars jadvali (tahrirlash, arxivlash, o'chirish)
- **Foydalanuvchilar** — 8 ta rol, qidiruv/filtr, tahrirlash, faolsizlantirish
- **Parolni tiklash** — login sahifasidan email orqali bir martalik havola (SHA-256 hash, 30 daqiqa muddat, Resend/SMTP hamda ulangan Telegram bot orqali yuborish, parol yangilanganda eski sessiyalarni bekor qilish)
- **Davomat va baholar** — 10 ballik baho, uy vazifasi bahosi (A'lo / Yaxshi / Qoniqarsiz)
- **Lidlar voronkasi** — Instagram, Telegram, telefon, tavsiya manbalari
- **Moliya** — to'lovlar, chegirmalar, xarajatlar, o'qituvchi oyliklari, qarzdorlar
- **KPI**, **direktor buyruqlari** (tanishdim belgisi bilan), **ichki chat** (5 MB gacha fayl)
- **Uy vazifalari va onlayn testlar** (Excel'dan savol import, avtomatik tekshirish)
- **O'quvchi va ota-ona kabineti**
- **Excel** — eksport va ommaviy import (o'quvchilar, o'qituvchilar, ota-onalar, lidlar)
- **EXXO CRM AI** — Gemini asosidagi yordamchi (test va buyruq tayyorlaydi)
- **Google va Telegram orqali kirish / ro'yxatdan o'tish**
- **Telegram bot** — davomat, to'lov va vazifalarni ko'rish; darsga kelmaganlik, to'lov,
  parolni tiklash va yangi buyruq haqida avtomatik xabarlar
- **SMS va xabarlar** (Eskiz.uz) — shablonlar (belgi va SMS soni), avtomatik xabarlar (to'lov, guruhga
  qo'shish, kelmadi, qarz eslatmasi, tug'ilgan kun; o'quvchi va ota-onaga, SMS va/yoki Telegram),
  ommaviy yuborish (guruh, kurs, holat, qarzdorlar, lidlar) va yuborish tarixi. `SMS_DRY_RUN=1` — sinov rejimi

## Rollar

| Rol | Asosiy huquqlar |
| --- | --- |
| ADMIN | Hammasi |
| MANAGER | Filial boshqaruvi, foydalanuvchilar, moliya, KPI, buyruqlar |
| RECEPTION | O'quvchi/ota-ona qo'shish, lidlar, guruhlar, to'lov qabul qilish |
| MARKETER | Lidlar |
| ACCOUNTANT | Moliya |
| TEACHER | O'z guruhlari, davomat, vazifalar |
| STUDENT / PARENT | Shaxsiy kabinet, vazifalar |

To'liq jadval: `src/lib/permissions.ts`.

## Texnologiyalar

Next.js 16 (App Router, Cache Components), React 19, TypeScript, Tailwind CSS 4,
Prisma 6 + PostgreSQL, `jose` (JWT), `bcryptjs`, `nodemailer`, `exceljs`.

## Ishga tushirish

```bash
cp .env.example .env   # DATABASE_URL va JWT_SECRET ni to'ldiring
npm install
npx prisma db push     # bazada jadvallarni yaratish
npm run dev
```

Brauzerda http://localhost:3000 ni oching, ro'yxatdan o'ting va markazingizni yarating.

## Muhit o'zgaruvchilari

| Nomi | Majburiy | Tavsif |
| --- | --- | --- |
| `DATABASE_URL` | ha | PostgreSQL ulanish manzili |
| `JWT_SECRET` | ha (production) | Sessiya tokenlarini imzolash kaliti, 32+ belgi |
| `GEMINI_API_KEY` | yo'q | AI yordamchi uchun. Bo'lmasa, AI ichki tahlil rejimida ishlaydi |
| `APP_URL` | yo'q | Saytning to'liq manzili (masalan `https://lxcrm.vercel.app`) |
| `RESEND_API_KEY` | yo'q | Parolni tiklash xatlarini Resend orqali yuborish |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE` | yo'q | Parolni tiklash xatlarini standart SMTP orqali yuborish |
| `EMAIL_FROM` | yo'q | Yuboruvchi manzil (masalan `EXXO CRM <noreply@markaz.uz>`) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | yo'q | Google orqali kirish (hozircha o'chiq) |
| `GOOGLE_SIGNIN_ENABLED`, `NEXT_PUBLIC_GOOGLE_SIGNIN` | yo'q | `1` bo'lsa Google orqali kirish qayta yoqiladi |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` | ha (kirish uchun) | Platforma boti — Telegram orqali kirish va ro'yxatdan o'tish (asosiy usul) |
| `PLANS_ENABLED` | yo'q | Tariflar sukut bo'yicha yoqiq. `0` qilinsa o'chadi va hamma markaz cheklovsiz ishlaydi |
| `PLAN_PRICE_STANDARD`, `PLAN_PRICE_PREMIUM`, `TRIAL_DAYS` | yo'q | Tarif narxlari (so'm/oy) va yangi markaz sinov muddati |
| `PLATFORM_ADMINS` | yo'q | Platforma egasi telefon/email (vergul bilan): `/dashboard/platform` da to'lovlarni tasdiqlaydi |
| `PLATFORM_SUPPORT_TELEGRAM` | yo'q | Tarif sahifasida to'lov uchun aloqa |
| `ENCRYPTION_KEY` | tavsiya (production) | Markaz bot tokenlarini shifrlash kaliti, 32+ belgi (bo'lmasa `DATABASE_URL` dan hosil qilinadi; keyin qo'shilsa, eski qiymatlar ham ochiladi) |
| `PREVIEW_DB_PUSH` | yo'q | `1` bo'lsa Vercel Preview build ham `prisma db push` qiladi. Faqat alohida test bazasi bilan |
| `CRON_SECRET` | ha (cron uchun) | `/api/cron/charges` (har kuni 00:30 Toshkent, avtomatik hisoblash), `/api/cron/messages` (har kuni 10:00 Toshkent, qarz eslatmasi va tug'ilgan kun SMS) va `/api/cron/content-publish` himoyasi. Bo'lmasa cron so'rovlari rad etiladi |
| `SMS_DRY_RUN` | yo'q | `1` bo'lsa SMS provayderga yuborilmaydi, faqat tarixga "Sinov" holatida yoziladi (pul sarflanmaydi). Eskiz kaliti umuman bo'lmasa ham shu rejim ishlaydi |
| `ESKIZ_EMAIL`, `ESKIZ_PASSWORD`, `ESKIZ_FROM` | yo'q | Zaxira Eskiz.uz hisobi: markaz Sozlamalar sahifasida o'z kalitini kiritmagan bo'lsa ishlatiladi (SMS puli shu hisobdan yechiladi) |
| `ESKIZ_API_BASE` | yo'q | Faqat test uchun: Eskiz API o'rniga soxta (mock) server manzili |

## Google orqali kirishni yoqish

Hozircha o'chiq (asosiy usul Telegram). Qayta yoqish: `GOOGLE_SIGNIN_ENABLED=1` va
`NEXT_PUBLIC_GOOGLE_SIGNIN=1`, so'ng quyidagi kalitlar.

1. [Google Cloud Console](https://console.cloud.google.com/apis/credentials) → **Create
   credentials → OAuth client ID** → turi **Web application**.
2. **Authorized redirect URIs** ga qo'shing: `https://SAYTINGIZ/api/auth/google/callback`
3. Berilgan Client ID va Client secret ni Vercel'da `GOOGLE_CLIENT_ID` va
   `GOOGLE_CLIENT_SECRET` ga yozing, saytni qayta deploy qiling.

## Telegram bot

Har bir o'quv markazi **o'z botini o'zi qo'shadi** — server sozlamalari shart emas:

1. Telegram'da [@BotFather](https://t.me/BotFather) → `/newbot` → bot nomi va username.
2. Saytga admin sifatida kiring → **Sozlamalar** → **Markaz Telegram boti** → tokenni
   joylang → **«Botni ulash»**. Token shifrlangan holda saqlanadi, webhook avtomatik o'rnatiladi.
3. Har bir foydalanuvchi (admin, xodim, o'quvchi, ota-ona) **Sozlamalar → Mening
   Telegramim → «Telegramni ulash»** ni bosadi va botda «Start» ni bosadi. Yoki botga
   telefon raqamini yuborib ulanadi.

Bot imkoniyatlari:
- O'quvchi/ota-ona: 📊 davomat, 💰 to'lovlar va qarz, 📝 vazifalar.
- Xodimlar: 📅 bugungi darslar, 📋 buyruqlar.
- Avtomatik xabarlar: darsga kelmadi/kechikdi (ota-onaga), to'lov qabul qilindi,
  yangi direktor buyrug'i.

**Saytga Telegram orqali kirish / ro'yxatdan o'tish** (login va register sahifalaridagi asosiy tugma)
uchun platformaning umumiy boti kerak: Vercel'da `TELEGRAM_BOT_TOKEN` va
`TELEGRAM_BOT_USERNAME` ni kiriting. Webhook birinchi foydalanishda o'zi o'rnatiladi.
Yangi odam botda «Start» ni bosgach, bot telefon raqamini so'raydi va shu raqamli akkauntga
Telegram ulanadi. **Kirish** sahifasidan kelgan notanish raqam akkaunt ochmaydi — «Siz bu raqam
orqali ro'yxatdan o'tmagansiz, administrator bilan bog'laning» deyiladi. Yangi markaz egasi (ADMIN)
akkaunti faqat **Ro'yxatdan o'tish** sahifasidagi Telegram tugmasi orqali ochiladi (o'sha bot,
so'rov turi `register`). Xodimlarni admin CRM ga telefon raqami bilan qo'shadi.

**Markaz boti orqali kirish.** Platforma boti faqat markaz egalari (ADMIN) uchun. Markaz egasi
Sozlamalar → «Markaz Telegram boti» da o'z botini ulaydi va u yerdagi kirish havolasini
(`/login?markaz=<slug>`) xodim va o'quvchilarga beradi — ular shu havola orqali markaz boti bilan
kiradi. Markazida o'z boti bor xodim platforma boti bilan kirsa, markaz botiga yo'naltiriladi.
Markaz boti faqat o'z markazi foydalanuvchilarini kiritadi. Boti yo'q markaz foydalanuvchilari
platforma boti bilan kiraveradi.

## AI agent (barcha chatlar)

**AI agent** sahifasi (faqat bosh admin): hamma kanalni bir tugma bilan to'xtatish, kanallar,
bosh admin ko'rsatmasi va har bir chatni alohida yoqish/o'chirish/pauza.

- **Telegram bot** — markaz botiga yozgan mijozlar.
- **Telegram guruhlar** — botni guruhga qo'shing. «Faqat murojaat» (@bot yoki botga javob)
  yoki «Hamma xabar» (BotFather → `/setprivacy` → Disable kerak).
- **Shaxsiy Telegram yozishmalari** — rasmiy Telegram Business orqali (Telegram Premium kerak):
  BotFather → Bot Settings → Business Mode → On; AI agent sahifasida «Botni yangilash»;
  Telegram → Sozlamalar → Telegram Business → Chatbotlar → markaz botini qo'shing.
  Faqat Telegrami CRM ga ulangan ADMIN ulay oladi. Egasi o'zi yozsa, AI shu chatda bir muddat jim turadi.
  Akkaunt paroli yoki sessiyasi saqlanmaydi (userbot ishlatilmaydi).
- **Instagram / Facebook** — Sozlamalarda ulanadi, AI agent sahifasidagi pauza va chat sozlamalari ularga ham ta'sir qiladi.
- **AI qo'ng'iroq markazi** — joy tayyor (`src/lib/channels/registry.ts`, `VoiceCallProvider`), provayder tanlanmagan.

## Tariflar

Sukut bo'yicha yoqiq (`PLANS_ENABLED=0` bilan o'chiriladi): Bepul / Standart / Premium (`src/lib/plans.ts`),
yangi markazga 14 kun Premium sinov, tariflardan oldin ochilgan markazlar to'liq imkoniyatda qoladi.
To'lov hozircha qo'lda: markaz **Sozlamalar → Tarif** da so'rov yuboradi, platforma egasi
(`PLATFORM_ADMINS`) **Platforma** sahifasida «To'landi» ni bosadi.

## Fayllar

Yuklangan fayllar (chat, buyruq, vazifa) bazada (`stored_files` jadvali) saqlanadi,
shuning uchun Vercel kabi serverless muhitda ham yo'qolmaydi. Bitta fayl — 5 MB gacha.

## Deploy (Vercel)

`npm run build` avval `prisma db push` bilan baza sxemasini yangilaydi, keyin ilovani
yig'adi. Vercel loyiha sozlamalarida `DATABASE_URL`, `JWT_SECRET` va `ENCRYPTION_KEY` ni kiriting.
Preview muhitida sxema yangilanmaydi (`PREVIEW_DB_PUSH=1` bo'lmasa).
