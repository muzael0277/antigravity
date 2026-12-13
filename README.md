# LXCRM — o'quv markazlari uchun CRM + LMS platformasi

Bir nechta o'quv markazi bitta platformada ishlaydi (multi-tenant). Har bir markaz
ma'lumotlari `center_id` bo'yicha to'liq ajratilgan.

## Imkoniyatlar

- **Filiallar, kurslar, xonalar, guruhlar** va dars jadvali (tahrirlash, arxivlash, o'chirish)
- **Foydalanuvchilar** — 8 ta rol, qidiruv/filtr, tahrirlash, faolsizlantirish, parolni tiklash
- **Davomat va baholar** — 10 ballik baho, uy vazifasi bahosi (A'lo / Yaxshi / Qoniqarsiz)
- **Lidlar voronkasi** — Instagram, Telegram, telefon, tavsiya manbalari
- **Moliya** — to'lovlar, chegirmalar, xarajatlar, o'qituvchi oyliklari, qarzdorlar
- **KPI**, **direktor buyruqlari** (tanishdim belgisi bilan), **ichki chat** (5 MB gacha fayl)
- **Uy vazifalari va onlayn testlar** (Excel'dan savol import, avtomatik tekshirish)
- **O'quvchi va ota-ona kabineti**
- **Excel** — eksport va ommaviy import (o'quvchilar, o'qituvchilar, ota-onalar, lidlar)
- **LXCRM AI** — Gemini asosidagi yordamchi (test va buyruq tayyorlaydi)
- **Google va Telegram orqali kirish / ro'yxatdan o'tish**
- **Telegram bot** — davomat, to'lov va vazifalarni ko'rish; darsga kelmaganlik, to'lov
  va yangi buyruq haqida avtomatik xabarlar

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
Prisma 6 + PostgreSQL, `jose` (JWT), `bcryptjs`, `exceljs`.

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
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | yo'q | Google orqali kirish |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` | yo'q | Telegram bot va Telegram orqali kirish |

## Google orqali kirishni yoqish

1. [Google Cloud Console](https://console.cloud.google.com/apis/credentials) → **Create
   credentials → OAuth client ID** → turi **Web application**.
2. **Authorized redirect URIs** ga qo'shing: `https://SAYTINGIZ/api/auth/google/callback`
3. Berilgan Client ID va Client secret ni Vercel'da `GOOGLE_CLIENT_ID` va
   `GOOGLE_CLIENT_SECRET` ga yozing, saytni qayta deploy qiling.

## Telegram botni yoqish

1. Telegram'da [@BotFather](https://t.me/BotFather) → `/newbot` → bot nomi va username.
2. Berilgan tokenni `TELEGRAM_BOT_TOKEN` ga, username ni (@ siz) `TELEGRAM_BOT_USERNAME`
   ga yozing, saytni qayta deploy qiling.
3. Admin sifatida kiring → **Filiallar** sahifasi → **Telegram bot** kartasida
   **«Botni ulash»** ni bosing (webhook avtomatik o'rnatiladi).

Bot imkoniyatlari:
- Saytdagi **Telegram** tugmasi → botda «Start» → sayt avtomatik kiradi (yangi
  foydalanuvchi bo'lsa, ro'yxatdan o'tadi va markaz yaratadi).
- Xodim, o'quvchi yoki ota-ona botga **telefon raqamini yuborib** akkauntini ulaydi
  (yoki saytda chap menyudagi «Telegramni ulash» orqali).
- O'quvchi/ota-ona: 📊 davomat, 💰 to'lovlar va qarz, 📝 vazifalar.
- Xodimlar: 📅 bugungi darslar, 📋 buyruqlar.
- Avtomatik xabarlar: darsga kelmadi/kechikdi (ota-onaga), to'lov qabul qilindi,
  yangi direktor buyrug'i.

## Fayllar

Yuklangan fayllar (chat, buyruq, vazifa) bazada (`stored_files` jadvali) saqlanadi,
shuning uchun Vercel kabi serverless muhitda ham yo'qolmaydi. Bitta fayl — 5 MB gacha.

## Deploy (Vercel)

`npm run build` avval `prisma db push` bilan baza sxemasini yangilaydi, keyin ilovani
yig'adi. Vercel loyiha sozlamalarida `DATABASE_URL` va `JWT_SECRET` ni kiriting.
