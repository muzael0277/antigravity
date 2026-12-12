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

## Fayllar

Yuklangan fayllar (chat, buyruq, vazifa) bazada (`stored_files` jadvali) saqlanadi,
shuning uchun Vercel kabi serverless muhitda ham yo'qolmaydi. Bitta fayl — 5 MB gacha.

## Deploy (Vercel)

`npm run build` avval `prisma db push` bilan baza sxemasini yangilaydi, keyin ilovani
yig'adi. Vercel loyiha sozlamalarida `DATABASE_URL` va `JWT_SECRET` ni kiriting.
