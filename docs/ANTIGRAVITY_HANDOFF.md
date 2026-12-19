# EXXO CRM — loyihani noldan hozirgi holatgacha tushuntirish (Antigravity / boshqa agent uchun)

Bu fayl yagona, mustaqil qo'llanma: loyiha nima, qanday ishga tushadi, qanday qurilgan, qaysi qoidalar buzilmasligi kerak, 0–7-bosqichlarda nima qilingan va keyin nima qoldi. Egasi o'zbek tilida gaplashadi: unga **o'zbekcha (lotin)** javob bering, interfeys ham o'zbek lotin.
Batafsil fayllar: `docs/AI_HANDOFF.md` (bosqichlar bo'yicha eslatmalar), `docs/EXXO_FINANCE_RULES.md`, `docs/EXXO_UPGRADE_PLAN.md`, `docs/EXXO_UPGRADE_AUDIT.md`, `docs/EXXO_CHANGELOG.md`, `docs/EXXO_TEST_RESULTS.md`, `docs/LEAD_API.md`.

## 1. Loyiha nima
**EXXO CRM** (kodda va ba'zi matnlarda eski nomi "LXCRM" — taxminan 44 joy, 25 fayl; Phase 19 da birdaniga almashtiriladi, qisman almashtirmang) — o'quv markazlari uchun ko'p markazli (multi-tenant) CRM + LMS: o'quvchilar, guruhlar/jadval, moliya (to'lov, hisob, qarzdorlik), lidlar, davomat, xabarlar (SMS/Telegram), AI agent. Production: `https://crm.exxo.uz` (Vercel loyiha `crm-amber-omega`). **`main` ga push qilinsa production avtomatik deploy bo'ladi.**

## 2. Texnologiyalar
Next.js 16.5 (App Router, `cacheComponents`), React 19, TypeScript, Tailwind 4, Prisma 6 + PostgreSQL, JWT (jose; httpOnly cookie `crm_token`), bcryptjs, exceljs, lucide-react, Vercel. Middleware faylining nomi `src/proxy.ts` (matcher: `/`, `/login`, `/register`, `/onboarding/*`, `/dashboard/*`; shu sabab `/f/*` va `/api/public/*` autentifikatsiyasiz).
**AGENTS.md talabi:** Next.js 16 eski versiyalardan farq qiladi — Next'ga xos kod yozishdan oldin `node_modules/next/dist/docs/` ni o'qing.

## 3. Repo va shoxlar
- Ishchi shox: **`claude/confident-wozniak-0zb2pb`** (har bosqich — alohida commit). Asosiy shox `main` = production.
- Commitlar: Phase 0 `5eab290`, 1 `039dd23`, 2 `7221cd4`, 3 `bdaaef9`, 4 `702afc4`, 5 `7575e2f`, Preview build tuzatmasi `2d78b30`, 6 `6ccdede`, 7 `182b3ef`.
- Kod joylashuvi: `src/app/api/**` (route.ts — faqat HTTP handler eksport qiladi, boshqa konstanta eksport qilsa build yiqiladi; dinamik `params` — Promise), `src/app/dashboard/**` (sahifalar), `src/components/**` (UI; `ui/` — Button, Modal, Field, Tabs, Badge…), `src/lib/**` (mantiq), `prisma/schema.prisma`, `scripts/integration/*.mjs` (HTTP integratsiya), `docs/`.
- Naqsh: **sof modul** (`*-core.ts`, DB va `@/` aliassiz, `.ts` kengaytmali nisbiy import, `import type`, enum yo'q) + **servis** (`*-service.ts`, Prisma) + **route** + **UI**. Sof modullar `npm test` bilan tekshiriladi.

## 4. Ishga tushirish, test, build
```bash
npm install                      # postinstall: prisma generate
npm test                         # birlik testlari (511 ta o'tishi kerak)
npx tsc --noEmit && npx eslint . # tur va lint (0 xato; 4 ta eski ogohlantirish bor)
```
Build skripti `scripts/vercel-build.mjs`: `prisma generate && prisma db push && next build`. **Production bazasiga qarshi mahalliy build/test qilmang.** Izolyatsiyalangan baza ishlating (nomi `exxo_upgrade`, `*_test` yoki `*_itest`):
```bash
export DATABASE_URL=<izolyatsiyalangan baza> JWT_SECRET=<kamida 16 belgi>
npx prisma db push && npx prisma generate     # --accept-data-loss QO'SHMANG
npx next build && CRON_SECRET=itest-cron node node_modules/next/dist/bin/next start -p 3999
NO_PROXY=127.0.0.1,localhost node scripts/integration/phase7-leads.mjs   # va phase1..phase6
```
Integratsiya skriptlari (`npm test` ga kirmaydi; baza nomi tekshiruvidan o'tmasa ishlamaydi): phase1 91, phase2 156, phase3 408, phase4 126, phase5 81, phase6 97, phase7 107 tekshiruv. `.env` dagi baza production bo'lishi mumkin — skriptlar uni rad etadi.

## 5. Muhit o'zgaruvchilari (faqat nomlar; qiymatlarni hech qayerga yozmang)
`DATABASE_URL`, `JWT_SECRET`, `ENCRYPTION_KEY`, `CRON_SECRET`, `APP_URL`, `BILLING_AUTO_CHARGE`, `SMS_DRY_RUN`, `ESKIZ_EMAIL`, `ESKIZ_PASSWORD`, `ESKIZ_FROM`, `ESKIZ_API_BASE`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_API_BASE`, `GRAPH_API_BASE`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_SIGNIN_ENABLED`, `NEXT_PUBLIC_GOOGLE_SIGNIN`, `RESEND_API_KEY`, `EMAIL_FROM`, `SMTP_HOST/PORT/USER/PASS/SECURE`, `PLATFORM_SUPPORT_TELEGRAM`. AI provayder kalitlari markaz sozlamalarida saqlanadi (shifrlangan). Kalitlarni kodga yozmang, to'liq chop etmang, chatga tashlamang; `.env` ni commit qilmang. Vercel'da `CRON_SECRET`/`APP_URL` mavjudligi tasdiqlanmagan.

## 6. Arxitektura va asosiy modullar
- **Tenant izolyatsiyasi:** har yozuv `centerId` bilan; har so'rovda `getCurrentUser()` → `user.centerId` bilan filtr. Mijozdan kelgan `centerId`/`branchId` ga ishonmang (`branchInCenter`).
- **Rollar:** ADMIN, MANAGER, RECEPTION, MARKETER, ACCOUNTANT, TEACHER, STUDENT, PARENT (+ SUPER_ADMIN platforma). Huquq: `can(user, section, action)` (`src/lib/permissions.ts`, `access-core.ts`); bo'lim `leads` — view/create/edit/archive; `settings edit` — standart bo'yicha faqat ADMIN. Har himoyalangan route'da tekshiring.
- **Audit:** `audit(user, {section, action, entityType, entityId, summary, before, after})` (fire-and-forget).
- **Tezlik chegarasi:** `checkRateLimit(key, limit, windowMs)` (bazada), `clientIp`, `rateLimitResponse`.
- **Telefon:** `normalizeUzPhone` (`src/lib/phone.ts`); lid takrori uchun oxirgi 9 raqam.
- **Xabarlar:** `MessageLog` (unique `dedupeKey`), `deliverLogs`, `queueDebtReminders` (`messages.ts`); SMS Eskiz (`SMS_DRY_RUN` sinov rejimi), Telegram bot.
- **AI:** ko'p provayderli qatlam (`src/lib/ai*.ts`), ijtimoiy tarmoq AI agenti (Telegram/Instagram/Facebook; WhatsApp yo'q), rolga bog'langan agent. Qoida: AI begona o'quvchi/mijoz ma'lumotini bog'lanmagan odamga oshkor qilmaydi.
- **Kron:** kunlik cron `CRON_SECRET` bilan; fon ishlari `job_runs` da kuzatiladi (Phase 5).
- **Fayllar** bazada saqlanadi (Vercel serverless).

## 7. Moliya qoidalari (buzilmasligi shart; to'liq: `docs/EXXO_FINANCE_RULES.md`)
- Pul — **butun so'm (UZS, Int)**; biznes sanalar **Asia/Tashkent** bo'yicha.
- **Balans = TUITION to'lov kreditlari − FAOL hisoblar (Charge) + hisob qaytarishlari (ChargeRefund)**. Manfiy balans = qarzdor.
- Tarixiy moliyaviy yozuvlar jimgina o'zgartirilmaydi: o'chirish o'rniga **void/qaytarish** (to'lovlar), hisoblar bekor qilinadi. O'quvchi kodi, hisob-faktura, chek, balans va tarix saqlanadi.
- Moliyaviy amallar **tranzaksiyada**, takroriy hisob/to'lovdan himoya (idempotentlik, unique kalitlar).
- Narx manbasi va tarixi (Phase 1), bo'lib to'lash/qaytarish/void (Phase 2), davrli hisoblash va imtiyozli kunlar (Phase 5), qarz yoshi — eng eski hisobdan boshlab yopish (FIFO), muddat = davr boshi + `graceDays` (Phase 6).

## 8. Bosqichlar: nima qilingan (0–7)
- **Phase 0 — audit:** `docs/EXXO_UPGRADE_*` hujjatlari, izolyatsiyalangan baza, baza chizig'i (test/tsc/lint/build).
- **Phase 1 — moliyaviy to'g'rilik:** narx manbasi (kurs/guruh/shaxsiy), narx xavfsizligi va tarixi, kassa va hisoblangan foyda hisoboti.
- **Phase 2 — to'lovlar:** to'lov oynasi, o'quvchi qidiruvi, usullar/maqsadlar, bo'lib to'lash (split), qaytarish tarixi va cheki, void, takrordan himoya. *Rollback istisnosi:* bazada `UZUM`/`OTHER` usulli to'lov bo'lsa eski kod yiqiladi.
- **Phase 3 — o'quvchilar:** ro'yxat, 15 bo'limli profil, ota-onalar, izoh, hujjat/shartnoma, kirish kartasi, holat o'tishlari, maxsus maydonlar, teglar.
- **Phase 4 — guruhlar va jadval:** kun bo'yicha vaqt, sig'im, kutish ro'yxati, yordamchi o'qituvchi, nusxalash, bitirish, to'qnashuvlar (o'qituvchi/xona/o'quvchi), istisnolar, bayramlar, kalendar, guruh profili. `group-rules.ts` olib tashlangan.
- **Phase 5 — hisoblash:** davrlar (30 kun/oylar/chorak/yil/maxsus), birinchi davr, bayram va uzrli qoidalari, oldindan ko'rish, fon ishlari monitoringi. *Rollback:* kodni qaytarishdan oldin davrli guruhlarni kalendar oyga o'tkazing.
- **Phase 6 — qarzdorlar CRM:** aloqa holatlari va to'liq tarix, mas'ul, va'da, qarz yoshi (1–7/8–15/16–30/31–60/60+), eski qarz tafsiloti, ommaviy eslatma (hisob-kitob → tasdiqlash, takrorsiz).
- **Phase 7 — savdo CRM:** sozlanadigan bosqich/manba/rad sabablari; kanban (drag-drop); lid kartasi, mas'ul, teglar, eslatma, tarix; takror aniqlash (advisory lock); arxiv/tiklash (eski DELETE arxivlaydi); o'quvchiga aylantirish; UTM hisoboti; ommaviy forma `/f/[slug]`; kalitli qabul API `POST /api/public/leads`. **Muhim:** `Lead.status` (enum) — bosqich turining nusxasi, KPI/dashboard/xabarlar/AI shunga tayanadi; bosqichni faqat `moveStage` bilan o'zgartiring; lid yaratishda `createLeadCore` (ichida `$executeRaw` bilan lock — `$queryRaw` yiqiladi).

## 9. 20 bosqichli reja
0 audit ✅ · 1 moliyaviy to'g'rilik ✅ · 2 to'lovlar ✅ · 3 o'quvchilar ✅ · 4 guruhlar/jadval ✅ · 5 hisoblash ✅ · 6 qarzdorlar CRM ✅ · 7 savdo CRM/lidlar ✅ ·
**8 sinov darslari (KEYINGI)** · 9 rolga asoslangan tahlil dashboardi · 10 hisobotlar markazi · 11 imtihonlar · 12 xodim vazifalari · 13 Telegram Mini App · 14 o'yinlashtirish · 15 kutubxona · 16 hujjat generatori (58mm/80mm/A5/A4/PDF: chek, qaytarish cheki, kirish kartalari, shartnoma, ofertа, sertifikat, diplom, davomat varag'i; QR da shaxsiy ma'lumot bo'lmasin) · 17 markaziy arxiv va sozlamalar · 18 xabar avtomatizatsiyasi · 19 UI/UX (navigatsiya tartibi, Ctrl+K, breadcrumb, "LXCRM"→"EXXO" almashtirish) · 20 test va topshirish.
**Phase 8 talabi:** alohida "Sinov darslari" moduli; tablar: Kelgusi, Bugun, Tugagan, Qatnashgan, Kelmagan, O'quvchiga aylangan, Rad etilgan; maydonlar: lid, o'quvchi, kurs, guruh, o'qituvchi, sana, davomat, mas'ul xodim, eslatma sanasi, konversiya holati; sinov o'quvchisini **dublikat hisob yaratmasdan** oddiy o'quvchiga aylantirish. Phase 7 da faqat minimal asos bor (`Lead.trialAt`, `trialGroupId`, tarixda TRIAL yozuvi, `convertToStudent`): Phase 8 shuni **kengaytirsin**, ikkinchi tizim yaratmasin. Har bosqichdan oldin `/tmp/.../orig_prompt.txt` emas, `docs/EXXO_UPGRADE_PLAN.md` va egasining asl talabini tekshiring; har bosqich oxirida `docs/AI_HANDOFF.md` yangilanadi.

## 10. Ma'lum cheklovlar / ochiq masalalar
- Sinov darsi natijasi/davomati (Phase 8); lid eslatmasi vaqti kelganda avtomatik xabar yo'q (Phase 18); ijtimoiy tarmoq AI agenti lid yaratmaydi; Excel importida UTM/teg yo'q; kanban 1000 lid bilan cheklangan.
- Qarz yoshi uchun alohida hisobot/Excel sahifasi yo'q (Phase 10); real SMS/Telegram qarz eslatmalari sinalmagan; muvaffaqiyatsiz eslatma shu kuni qayta yuborilmaydi (kunlik dedupe).
- "LXCRM" matnlari (F-16, Phase 19); Phase 11 imtihon to'liq ekran Modal tekshiruvi (F-18); Phase 16 hujjatlar `printHtml` ni kengaytiradi.
- Google orqali ro'yxatdan o'tish: A (markazsiz admin yaratadi) / B (faqat mavjud foydalanuvchilar) — egasi hali javob bermagan. DeepSeek AI'ni egasi jonli sinab ko'rishi kerak. Instagram nashr qilish Meta App Review talab qiladi.
- Vercel Preview: dev shoxga push Preview build'ni ishga tushiradi va `prisma db push` bajaradi; Preview muhitida o'z `DATABASE_URL`/`JWT_SECRET` bo'lishi kerak (`scripts/vercel-build.mjs` yo'q `DATABASE_URL` ni kechiradi).
- Brauzer tekshiruvida HTML5 drag-drop (Playwright) ba'zan tasodifiy o'tmaydi.

## 11. Xavfsizlik va ish qoidalari (majburiy)
1. **Egasining aniq roziligisiz `main` ga birlashtirmang va production'ga deploy qilmang.** PR faqat so'ralganda. Faqat `claude/confident-wozniak-0zb2pb` ga `git push -u origin <shox>` (rad etilsa fetch+merge; force-push va rebase yo'q).
2. **`prisma db push --accept-data-loss` ishlatmang**, production bazasini reset qilmang. Sxema faqat **qo'shimcha** (yangi ixtiyoriy ustun/jadval). Mavjud jadvalga UNIQUE qo'shmang (`db push` rad etadi). `prisma format` ishga tushirmang.
3. Sinov/build/integratsiya faqat izolyatsiyalangan bazada.
4. Kalit va parollarni kodga yozmang, chop etmang, commit qilmang; kalitlarni egasi Vercel env'ga qo'yadi. Ommaviy yo'llar (`/f/*`, `/api/public/*`) ma'lumot sizdirmasin.
5. Mavjud ishlayotgan auth, funksiya va EXXO brendini buzmang; qayta yozmang; komponent/kutubxonalarni qayta ishlating; dublikat funksiya yaratmang. Umumiy "tugadi" demang — faqat amalga oshirilgan va tekshirilganini.
6. Commit xabari oxiriga (agar Claude Code ishlatilsa) kerakli muallif qatorlari qo'shiladi; kodda model nomini yozmang.
7. Rollback: sxema qo'shimcha, shuning uchun Vercel'ning **oldingi deploy'iga qaytish** (eski commit'ni qayta build qilmang: `db push` yangi ustun/jadvallarni tashlashga urinadi).

## 12. UI va kod konvensiyalari
Interfeys matni — o'zbek lotin, to'g'ri apostrof (`'`). ESLint: `next core-web-vitals` + TS; effekt ichida sinxron `setState` yo'q (`.then` ichida); komponent ichida komponent yaratmang; render paytida `Date.now()` chaqirmang. Jadvallar mobilda `overflow-x-auto relative` ichida. Forma maydoni: `Field` (render-prop) + `inputClass`. `fetchJson`/`sendJson` (`src/lib/fetch-json.ts`). Birinchi kirishda WelcomeTour oynasi chiqadi ("O'tkazib yuborish").
