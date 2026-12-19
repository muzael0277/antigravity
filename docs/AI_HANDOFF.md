# AI handoff: what was changed and how the project works now

This note is for any AI coding agent (for example Google Antigravity) that works on this
repository after the Claude Code sessions of December 2026. Read it before changing code.
The owner speaks Uzbek: answer them in Uzbek.

## Project in one paragraph

LXCRM is a multi-tenant CRM + LMS for education centers. Stack: Next.js 16.5 (App Router,
`cacheComponents`), React 19, Prisma 6 + PostgreSQL, Tailwind. Every business record is
scoped by `centerId`. Auth is a JWT (jose) in the httpOnly cookie `crm_token`. Middleware
lives in `src/proxy.ts` (Next 16 name, not `middleware.ts`). Deploy is Vercel; the build
script runs `prisma generate && prisma db push && next build`, so the DB schema is synced on
every deploy.

## Rules to keep

- Next.js 16 differs from older versions: read `node_modules/next/dist/docs/` before using
  an API (see `AGENTS.md`).
- Route files (`route.ts`) may export only HTTP handlers. Exporting any other constant breaks
  the build.
- Schema changes must be additive and nullable (new optional columns / new tables).
  `prisma db push` runs on production deploy; a destructive change would drop data.
- Always filter queries by the current user's `centerId`. Never trust a `centerId` sent by
  the client.
- Never commit `.env`. Document new variables in `.env.example` and `README.md`.
- Check before pushing: `npx tsc --noEmit`, `npx eslint src`, `npm run build`.

## What was done (commits on `main`)

### 1. `1ff38aa`: security and completeness pass
- Role checks on API routes; center scoping fixed where it was missing.
- Uploaded files are stored in the DB (`StoredFile`) instead of the local disk (Vercel's
  disk is not persistent).
- Edit and delete added across modules. UI polish on the dashboard pages.

### 2. `37a4c23`: duplicate protection and editing everywhere
- Creating a record that duplicates an existing one is rejected with HTTP 409 and an Uzbek
  message: students and leads by phone (last digits match), groups by name, payments
  (same student, amount, date), and more.
- Every module has an edit endpoint (`PATCH`) and an edit button in the UI.
- `FormModal` gained `showIf` and the `month` and `date` field types.
- Shared logic in `src/lib/group-rules.ts`, `src/lib/schedule.ts` and `src/lib/quiz.ts`.
- PATCH handlers keep fields that were not sent (they used to wipe them).

### 3. `8588fa8`: Google and Telegram sign-in, Telegram bot
- Google OAuth (code flow, without NextAuth):
  - `src/app/api/auth/google/route.ts` and `src/app/api/auth/google/callback/route.ts`.
  - Protected by a `g_oauth_state` cookie.
- Telegram login works by deep link, with no widget:
  - `POST /api/auth/telegram/start` creates a `TelegramLoginRequest` and returns
    `t.me/<bot>?start=<token>`.
  - The user presses Start; the bot webhook confirms the request.
  - The page polls `GET /api/auth/telegram/status`. It is single-use and tied to the
    httpOnly cookie `tg_req`.
- Shared helpers in `src/lib/social-auth.ts`:
  - `findOrCreateSocialUser`: a verified Google email links to an existing account.
  - `setSessionCookie`.
  - `appOrigin`: uses `APP_URL`, otherwise the request origin.
- The bot logic is in `src/lib/telegram-bot.ts` (`handleTelegramUpdate`):
  - `/start <token>` confirms a login or link request.
  - Contact sharing links an existing account by phone. It only accepts the user's own
    contact (`contact.user_id === from.id`) and only within the bot's center.
  - Role menus:
    - student/parent: attendance, debts, assignments;
    - staff: today's lessons, orders;
    - everyone: `/profil`, `/chiqish`.
- Notifications in `src/lib/notify.ts`, sent with `after()` so they never block or break the
  request. Messages go out on:
  - attendance marked ABSENT/LATE (only when the status changed);
  - a payment is recorded;
  - an order is created.

### 4. `aa5e519`: Settings page; each center connects its own bot
- New page `/dashboard/settings` ("Sozlamalar", in the sidebar for every role). Component:
  `src/components/SettingsManager.tsx`. Sections:
  1. **Mening Telegramim**: link or unlink your own Telegram account.
  2. **Markaz Telegram boti** (ADMIN only): paste a BotFather token, connect or disconnect.
  3. **Mening profilim**: name, phone, email.
  4. **Parolni o'zgartirish**: requires the current password.
  5. Center info card (ADMIN only).
- API `src/app/api/settings/telegram-bot/route.ts`:
  - GET returns the status.
  - POST `{ token }` validates the token with `getMe`, refuses a bot already used by another
    center (409), and sets a webhook to `/api/telegram/webhook/<centerId>` with a random
    secret.
  - DELETE removes the webhook.
- Webhooks:
  - Center bot: `src/app/api/telegram/webhook/[centerId]/route.ts`.
  - Platform bot (login): `src/app/api/telegram/webhook/route.ts`.
  - Both verify `x-telegram-bot-api-secret-token` with a timing-safe compare.
- Bot tokens are stored encrypted (AES-256-GCM, `src/lib/secret-box.ts`). The key comes from
  `ENCRYPTION_KEY`, falling back to `DATABASE_URL`.
- New Prisma fields:
  - `Center.telegramBotToken`, `Center.telegramBotUsername`, `Center.telegramWebhookSecret`;
  - `TelegramLoginRequest.botCenterId`;
  - `ChatMessage.editedAt`.
- `src/lib/telegram.ts`:
  - `botForCenter(centerId)` returns the center bot, falling back to the platform bot.
    Notifications use the bot of each user's center.
  - `TELEGRAM_API_BASE` can point at a mock server for tests.
- Removed: the old `/api/telegram/setup` route and `TelegramBotCard`.
- Platform bot serves only center owners (ADMIN). Staff, students and parents who log in or
  link through it get a link to their center's own bot instead of the menu
  (`src/lib/platform-bot-core.ts`). If the center has no bot yet, they are told to ask the admin.

### 5. AI agent: Telegram (markaz boti), Instagram Direct, Facebook Messenger
- Telegram: markaz botiga ro'yxatdan o'tmagan odam oddiy matn yozsa, AI javob beradi (buyruqlar va
  menyu o'zgarmaydi). Yoqish: Sozlamalar → Ijtimoiy tarmoqlar → Telegram. Standart holati o'chiq
  (`Center.aiReplyTelegram`).
- WhatsApp olib tashlangan (pullik Business API). Faqat Telegram, Instagram va Facebook.
- Sozlamalar sahifasida (faqat ADMIN) "Ijtimoiy tarmoqlar" bo'limi. Har bir markaz kanal kalitlarini
  o'zi kiritadi: ID, Access token, App Secret. Kalitlar `sealSecret` bilan shifrlanadi, API ularni
  faqat niqoblangan holda qaytaradi.
- Jadvallar (additive): `SocialChannel` (kanal, externalId, shifrlangan kalitlar, verifyToken,
  enabled) va `SocialMessage` (IN/OUT, mijoz ID, takror xabarni oldini olish uchun
  externalMessageId).
- Webhook: `/api/social/webhook/[centerId]/[channel]`. GET Meta tasdiqlashi (verify token),
  POST xabarlar. Har bir POST `X-Hub-Signature-256` bilan tekshiriladi, imzo bo'lmasa 403.
  Javob `after()` ichida yuboriladi.
- Kod: `src/lib/social-core.ts` (sof: imzo, xabar ajratish; testlari bor),
  Telegram AI: `src/lib/telegram-bot.ts` (`replyWithAgent`),
  `src/lib/social-agent.ts` (kalitlar, Graph API javobi, AI agenti),
  `src/app/api/settings/social-channels/route.ts` (ulash, yoqish/o'chirish, uzish).
- AI: barcha chaqiruvlar `llm` router orqali (7-bo'lim). Ulanmagan odamga ko'rsatmada faqat ochiq ma'lumot
  bor (markaz, filiallar, kurslar, guruhlar jadvali). Shaxsiy ma'lumot KIRMAYDI.
- Rol bo'yicha kirish (ulangan hisob):
  - Ulanish: CRM'da Sozlamalar → "Mening Instagram / Facebook hisobim" → kod olish
    (`POST /api/social/link-code`, 8 belgi, 10 daqiqa, bir marta). Kontakt sahifaga
    `/ulash KOD` deb yozadi. Hash saqlanadi (`SocialLinkCode`), bog'lash `SocialIdentity` da.
    `/chiqish` bilan uziladi. Telegram'da ulash telefon raqami orqali (eski oqim).
  - Funksiyalar (`src/lib/social-tools.ts`, ro'yxat `src/lib/social-policy.ts`): model faqat
    ruxsat etilgan funksiyalarni chaqira oladi. Har bir funksiya shaxsni bazadan oladi va
    so'rovni shu shaxs doirasiga cheklaydi (o'qituvchi: faqat o'z guruhi; ota-ona: faqat
    bog'langan farzandi). Model yuborgan ID'ga ishonilmaydi.
  - Rollar: ADMIN/MANAGER/RECEPTION/MARKETER/ACCOUNTANT (ruxsatga qarab markaz ma'lumoti),
    TEACHER (o'z guruhlari, davomat, maosh/KPI), STUDENT (o'z jadvali, davomati, vazifalari,
    to'lovlari), PARENT (bog'langan farzandlar).
  - Funksiya chaqiruvi: `askAgent(prompt, history, tools)` → `llm.runWithTools`, 4 tagacha aylanish.
    Funksiya e'lonlari neytral JSON Schema (`toolSpecs`), router uni provayder formatiga o'giradi.
- Kod: `src/lib/link-code.ts` (kod, hash; testlari bor), `src/app/api/social/link-code/route.ts`.
- Takror javob yo'q: bir xil `mid` ikkinchi marta kelsa, saqlanmaydi.
- Meta 24 soat qoidasi: Messenger/Instagram 24 soatdan keyin javob bermaydi.
- Test: `GRAPH_API_BASE`, `GEMINI_API_BASE`, `TELEGRAM_API_BASE` bilan soxta serverlar ulanadi.
  Haqiqiy Meta kalitlari bilan hali sinalmagan.
  Rol ssenariylari (o'qituvchi, ota-ona, ulanmagan, /ulash, /chiqish, kod bir marta) soxta
  Gemini/Graph serveri bilan webhook orqali sinalgan. Telegram ulangan hisob uchun AI javobi
  alohida sinalmagan.

### 6. AI chat (admin va marketing): post yozish, ko'rib chiqish, joylash
- Sidebar'da "AI chat" faqat ADMIN va MARKETER ga ko'rinadi (`canUseAiChat`, `src/lib/content-core.ts`).
  Sahifa: `/dashboard/ai-chat`, komponent `src/components/AiChatManager.tsx`.
- Oqim: mavzu yoziladi → AI matn yozadi (markaz kurslari, narxlari, guruhlari bilan) va
  rasm yaratadi (`generateImage`, hozircha faqat Gemini). Natija faqat QORALAMA (`ContentPost.status = DRAFT`).
- AI hech narsani o'zi joylamaydi. Joylash faqat odam "Hozir joylash" yoki rejalashtirishni
  bosganda. Yagona avtomatik yo'l: `/api/cron/content-publish`, u faqat odam rejalashtirgan
  (`SCHEDULED`) postlarni, vaqti kelganda joylaydi. Himoya: `CRON_SECRET`.
- Kanallar: Telegram kanal (markaz boti kanalga admin bo'lishi kerak, kanal ID `Center.telegramChannelId`),
  Instagram post va story (Meta Content Publishing: `/media` → `/media_publish`, Instagram
  biznes hisobi `SocialChannel` INSTAGRAM orqali ulangan bo'lishi kerak). Reels (video) hali yo'q.
- Rasm ochiq URL orqali beriladi: `/api/content/media/[id]/[token]` (token tasodifiy, 48 hex).
  Admin ko'rish uchun `/api/ai-chat/images/[id]` (kirish talab qiladi).
- Holatlar: DRAFT, SCHEDULED, PUBLISHING (atomik qulf, ikki marta joylanmaydi), PUBLISHED, FAILED.
  Nashr qilingan post o'zgarmaydi. FAILED post tuzatilgach qayta joylanadi.
- Jadvallar (additive): `content_posts`, `content_images`; `centers.telegram_channel_id`.
- Kalendar: haftalik ko'rinish (Toshkent vaqti), postlar sanasi = nashr yoki rejalashtirish vaqti.
- Test: soxta Gemini/Graph/Telegram bilan 34 ta tekshiruv o'tdi (ruxsat, qoralama, public media,
  Telegram va Instagram nashri, FAILED → qayta, rejalashtirish, cron). Haqiqiy Meta App Review
  va Instagram biznes hisobi bilan hali sinalmagan.
- Ochiq nuqtalar: `vercel.json` da content-publish cron kuniga bir marta (Hobby). Minutlik
  rejalashtirish uchun Pro reja yoki tashqi cron kerak.

### 7. Balans va avtomatik hisoblash (`feature/edusys-gaps`, 1-bosqich)

- **Model:** balans = balansga kirgan to'lovlar (summa + chegirma − qaytarilgan) − faol hisoblar
  (`Charge`, status ACTIVE) + hisob qaytarishlari (`ChargeRefund`). Manfiy balans = qarzdor.
  Eski "oylik narx − shu oy to'langan" mantiqi hamma joyda olib tashlandi (dashboard, moliya,
  portal, Telegram bot, `social-tools.ts`, AI, Excel eksport).
- **Kod:** sof matematika `src/lib/billing.ts` (testlar `billing.test.ts`, `npm test`),
  DB mantiqi `src/lib/billing-service.ts`. `route.ts` fayllarida faqat HTTP handlerlar.
- **Narx:** kursda `pricingType` (MONTHLY | PER_LESSON | PACKAGE), `lessonPrice`,
  `packagePrice`, `packageLessons`; guruhda ixtiyoriy `pricingType`, `price`, `packageLessons`.
  Ustuvorlik: shaxsiy narx/chegirma (`StudentPrice`, validFrom/validTo, faqat keyingi hisoblarga)
  > guruh > kurs.
- **Oylik:** oy o'rtasida qo'shilsa narx × qolgan dars kunlari ÷ oydagi dars kunlari, 1000 ga
  yaxlitlanadi; keyin har oy 1-sanada to'liq oy. **Darsbay:** davomat saqlanganda (sozlama
  `Center.billAbsentLessons`, standart true: "Kelmadi" ham hisoblanadi). **Paket:** boshlanishda
  va darslar tugaganda yangi paket.
- **Muzlatish** (`GroupFreeze`) va **chiqish/ko'chirish** hisobni o'chirmaydi: kunlar bo'yicha
  `ChargeRefund` (reason FREEZE/LEAVE) yoziladi; muzlatish bekor qilinsa manfiy tuzatish yoziladi.
- **Takror hisoblamaslik:** `Charge.uniqueKey` UNIQUE (oylik/paket — a'zolik `GroupStudent.id`
  bo'yicha, darsbay — o'quvchi+guruh+sana). Bekor qilingan hisob kalitni saqlaydi, qayta tug'ilmaydi.
- **Boshlanish sanasi:** `Center.billingStartedAt` birinchi hisoblashda o'rnatiladi; undan oldingi
  to'lovlar (paidAt yoki forMonth oldin) balansga kirmaydi, undan oldingi davrlar hisoblanmaydi.
- **To'lov qaytarish:** `Payment.refundedAmount/refundedAt/refundNote` (qisman ham mumkin).
- **Cron:** `/api/cron/charges` (Bearer `CRON_SECRET`), `vercel.json` da har kuni 19:30 UTC
- **Yoqish/o'chirish:** avtomatik hisoblash (cron, ENROLL, ATTENDANCE) faqat `BILLING_AUTO_CHARGE=1` bo'lsa ishlaydi (`autoChargingEnabled()`). 2026-12-14 dan beta davrida o'chiq; qo'lda hisoblash (BUTTON, MANUAL) ishlaydi.
  (00:30 Toshkent). Admin tugmasi: Moliya sahifasida "Muddati kelganlarni hisoblash"
  (`POST /api/finance/charges`). Ikkalasi ham idempotent.
- **UI:** `/dashboard/users/[id]` o'quvchi profili (balans, to'lovlar, hisoblar, yechish,
  qaytarish, muzlatish, shaxsiy narx), `/dashboard/debtors` "Qarzdorlar" (holat va izoh —
  `DebtorNote`), Sozlamalar → "Hisob-kitob" (admin).
- **Huquqlar:** yozish — `finance:manage` (ADMIN, MANAGER, RECEPTION, ACCOUNTANT); ko'rish —
  `finance:view`; sozlama — faqat ADMIN. Guruhga qo'shish/chiqarish — `groups:manage`.

### 8. Ish haqi: stavkalar va oylik vedomost (`feature/edusys-gaps`, 2-bosqich)

- **Sahifa:** `/dashboard/salaries` "Ish haqi" (sidebar'da Qarzdorlar ostida), komponent
  `src/components/SalariesManager.tsx`. Oy almashtirgich, "Vedomost" (O'qituvchilar + Boshqa xodimlar:
  Hisoblangan / To'langan / Qoldiq, Tafsilot, To'lash) va "Stavkalar" yorliqlari.
- **Jadval:** `salary_rates` (`SalaryRate`): `type` PER_STUDENT | REVENUE_PERCENT | PER_ATTENDANCE |
  FIXED_MONTHLY, `amount` (so'm) yoki `percent`, ixtiyoriy doira `groupId` yoki `courseId`, guruh hajmi
  `minStudents..maxStudents` (chegaralar kiradi), `validFrom`/`validTo` (YYYY-MM), `archivedAt`.
  Yangi ustun: `expenses.salary_month` (YYYY-MM). Hammasi additive.
- **Stavka tanlash (guruh uchun bitta):** shu oyda amal qiladigan va guruh hajmiga mos stavkalardan
  aniqroq doira (guruh > kurs > umumiy), keyin oraliq berilgani, keyin eng kech `validFrom`, keyin eng
  yangisi. FIXED_MONTHLY guruhga bog'liq emas, xodimga bitta (eng oxirgisi), guruh summalariga qo'shiladi.
  Guruh stavkalari faqat o'qituvchiga; boshqa xodimlarga faqat qat'iy oylik.
- **Hisob:** o'quvchilar soni = hozir guruhda turgan (oy oxirigacha qo'shilgan) + shu oy guruh bo'yicha
  avtomatik hisobi (Charge) bor o'quvchilar; tushum = shu oyga tegishli (`periodStart`) guruhning ACTIVE
  hisoblari − ularning `ChargeRefund` lari (to'langan pul emas, hisoblangan summa; manfiy bo'lsa 0);
  davomat = guruh darslaridagi PRESENT + LATE belgilar. Summalar butun so'mga yaxlitlanadi.
  Guruh o'qituvchisi = hozirgi `Group.teacherId`. Hisob jonli (snapshot yo'q): stavka tahrirlansa o'sha
  oylar qayta hisoblanadi; shuning uchun yangi shartlar uchun yangi stavka qo'shib, eskisini arxivlang.
- **Arxivlash:** o'chirilmaydi; `archivedAt` va `validTo = joriy oy − 1` qo'yiladi, o'tgan oylar o'zgarmaydi.
  Arxivlangan stavka tahrirlanmaydi. Takror (bir xil shartli faol stavka) → 409.
- **To'lash:** `POST /api/finance/salaries/pay` SALARY `Expense` yaratadi (`teacherId` = xodim,
  `salaryMonth`, sarlavha "Ish haqi: Dekabr 2026 (izoh)"). Qisman to'lov mumkin. Qoldiqdan ko'p to'lov
  409 `{ overpay: true }` qaytaradi; UI ogohlantirib, tasdiqlansa `confirmOverpay: true` bilan avans
  sifatida yozadi (qoldiq manfiy ko'rinadi). Bir kunda bir xil oy+summa → 409.
  To'langan = `salaryMonth` shu oy bo'lgan SALARY xarajatlari; eski yozuvlarda (`salaryMonth` bo'sh)
  `spentAt` oyi. Moliya sahifasidagi qo'lda SALARY xarajati ham endi `salaryMonth` oladi (standart: joriy oy).
  To'lovni o'chirish = Moliya xarajatini o'chirish (`DELETE /api/finance?type=expense`).
- **API:** `GET /api/finance/salaries?month=`, `GET /api/finance/salaries/staff/[userId]?month=`,
  `GET|POST /api/finance/salaries/rates`, `PATCH|DELETE(=arxiv) /api/finance/salaries/rates/[id]`,
  `POST /api/finance/salaries/pay`.
- **Huquqlar** (`src/lib/salary.ts`): boshqarish (stavka, to'lash) — ADMIN, MANAGER, ACCOUNTANT
  (`canManageSalaries`); butun vedomostni ko'rish — yana RECEPTION (faqat o'qish); TEACHER faqat
  o'z qatori, tafsiloti va stavkalarini ko'radi; boshqalar 403.
- **Kod:** sof `src/lib/salary.ts` (testlar `salary.test.ts`), DB `src/lib/salary-service.ts`.

### 9. SMS va avtomatik xabarlar (3-bosqich)

- **Sahifa:** `/dashboard/messages` "Xabarlar" (`MessagesManager.tsx`), ruxsat `messages:send`
  (ADMIN, MANAGER, RECEPTION). Bo'limlar: Yuborish (ommaviy), Shablonlar, Avtomatik, Tarix.
  SMS provayder: Sozlamalar → "SMS provayder (Eskiz.uz)" (`SmsSettingsSection.tsx`, faqat ADMIN).
- **Kod:** sof funksiyalar `src/lib/sms-core.ts` (shablon, SMS uzunligi, telefon, kun tekshiruvlari;
  testlar `sms-core.test.ts`), provayder `src/lib/sms.ts` (Eskiz: `/auth/login` email+parol → token,
  `/message/sms/send` mobile_phone/message/from; token 25 kun keshlanadi, 401 da bir marta qayta
  kiradi), yuborish va qoidalar `src/lib/messages.ts`, kirish `src/lib/messages-auth.ts`,
  matn tekshiruvi `src/lib/messages-input.ts`.
- **Kalitlar:** `MessageSettings` (markaz bo'yicha bitta): email, parol va token `sealSecret` bilan
  shifrlangan, API faqat niqoblangan parolni qaytaradi. Saqlashda Eskiz'ga kirib tekshiriladi (SMS
  yuborilmaydi). Markaz kaliti bo'lmasa `ESKIZ_EMAIL/ESKIZ_PASSWORD/ESKIZ_FROM` env zaxirasi.
- **Sinov rejimi:** `SMS_DRY_RUN=1` yoki hech qanday kalit yo'q → provayderga so'rov yo'q, `MessageLog`
  holati `DRY_RUN`. Testda `ESKIZ_API_BASE` va `TELEGRAM_API_BASE` bilan soxta server ulanadi.
- **Jadvallar (additive):** `message_settings`, `message_templates`, `message_rules`
  (markaz + hodisa UNIQUE), `message_logs` (har bir SMS/Telegram xabari: holat PENDING → SENDING →
  SENT | DRY_RUN | FAILED | SKIPPED, qismlar soni, xato, `dedupeKey` UNIQUE); `users.birth_date`
  (YYYY-MM-DD, Foydalanuvchilar → tahrirlash).
- **Shablon o'zgaruvchilari:** `{student} {group} {date} {balance} {debt} {amount} {school}`. Noma'lum
  o'zgaruvchi saqlanmaydi (400). SMS'da ʻ ʼ ‘ ’ “ ” oddiy ' va " ga almashtiriladi: matn GSM-7 bo'lib
  160/153 belgili qoladi (kirill/Unicode 70/67).
- **Avtomatik qoidalar** (Xabarlar → Avtomatik, faqat ADMIN o'zgartiradi): PAYMENT (to'lov kiritilganda,
  `api/finance`), GROUP_ADD (guruhga qo'shish va ko'chirish), ABSENT (davomatda "Kelmadi", holat
  o'zgarganda), DEBT va BIRTHDAY (cron). Har qoida: SMS va/yoki Telegram, o'quvchi va/yoki ota-ona,
  alohida matnlar. Triggerlar `after()` ichida, so'rovni kechiktirmaydi va xato bo'lsa buzmaydi.
  Qoidada Telegram yoqilgan bo'lsa, eski `notify.ts` Telegram xabari (to'lov, "Kelmadi") o'rniga qoida
  matni ketadi; "Kechikdi" va o'chiq qoidalar uchun eski xabar o'zgarmagan.
- **Takror yo'q:** avtomatik xabar `dedupeKey` = markaz:hodisa:manba:qabul qiluvchi:kanal (to'lov ID,
  a'zolik ID, guruh/sana/o'quvchi, yoki kun/o'quvchi). Cron ikki marta ishlasa ham bir kunda bitta.
- **Cron:** `/api/cron/messages` (Bearer `CRON_SECRET`), `vercel.json` da har kuni 05:00 UTC (10:00
  Toshkent, hisob cronidan keyin). DEBT: oyning tanlangan kunlari (bo'sh = har kuni), eng kam qarz.
- **Ommaviy yuborish:** auditoriya (guruhlar, kurslar, o'quvchi holati, qarzdorlar, lidlar) → avval
  `POST /api/messages/audience` son hisoblaydi → tasdiqlash oynasi → `POST /api/messages/send`
  (`confirm: true` va `expectedCount` talab qilinadi; son o'zgargan bo'lsa 409). Bir martada ≤ 3000
  xabar, markaz bo'yicha soatiga 20 marta. Yozuvlar PENDING bo'lib yaratiladi va `after()` da yuboriladi.
  Lidlarga faqat SMS. Telegram faqat Telegram ulagan foydalanuvchilarga (markaz boti, bo'lmasa platforma boti).
- **Ochiq nuqtalar:** haqiqiy Eskiz hisobi bilan sinalmagan (soxta server bilan: kirish, yuborish,
  401 → qayta kirish, xato). Eskiz o'z nick uchun matnlarni oldindan tasdiqlashni talab qilishi mumkin.
  Yetkazib berish holati (callback) yo'q: SENT = Eskiz qabul qildi. SENDING holatida qolib ketgan yozuv
  (server o'chsa) qayta yuborilmaydi. Juda katta ommaviy yuborish Vercel funksiya vaqtiga sig'masligi mumkin.
### 10. Onlayn testlar (imtihon), 5-bosqich

- **Model (additive):** mavjud `Assignment` (type QUIZ) kengaytirildi: `shuffleQuestions`, `shuffleOptions`,
  `attemptsAllowed` (0 = cheksiz, standart 1), `passPercent`, `showScore`, `showAnswers`, `availableFrom`,
  `availableTo` (`timeLimitMin` avvaldan bor). `QuizQuestion` ga `kind`, `payloadJson`, `points`, `explanation`,
  `imagePath`/`imageMime`, `sectionId` qo'shildi. Yangi jadvallar: `quiz_sections` (PLAIN | LISTENING | READING,
  passage, audio havola yoki fayl) va `quiz_attempts` (har bir urinish: seed, startedAt, deadlineAt, javoblar,
  natija). Eski A-D savollar (`payloadJson = null`) SINGLE sifatida o'qiladi va yangi oqimda yechiladi.
- **Savol turlari:** SINGLE, MULTIPLE, TRUE_FALSE, SHORT (bir nechta javob), FILL_BLANK (matnda `{{javob|muqobil}}`),
  MATCHING (o'ng tomon aralashtiriladi). Rasm (StoredFile) va izoh ixtiyoriy.
- **Ball:** SINGLE/TF/SHORT — to'liq yoki 0. MULTIPLE — ball × max(0, (to'g'ri tanlangan − noto'g'ri tanlangan) /
  to'g'ri soni). MATCHING va FILL_BLANK — to'g'ri qismlar ulushi. Matn solishtirish: harf, ortiqcha bo'sh joy va
  apostrof turlari (o', o‘, oʻ) farqi e'tiborsiz. Hammasi `src/lib/exam.ts` da (testlar `exam.test.ts`).
- **Vaqt (serverda):** urinish boshlanganda `deadlineAt = min(start + vaqt, availableTo)`. 30 s muhlatdan keyin
  kelgan javob qabul qilinmaydi: urinish oxirgi avtosaqlangan javoblar bilan yakunlanadi (`autoFinished`).
  Muddati o'tgan ochiq urinishlar har qanday o'qishda (holat, natija, boshlash) avtomatik yakunlanadi.
- **Xavfsizlik:** baho faqat serverda, bazadagi savollardan. O'quvchiga beriladigan varaqda to'g'ri javoblar yo'q;
  `/api/assignments` o'quvchiga test savollarini bermaydi. Boshlash advisory lock bilan (bitta ochiq urinish),
  topshirish atomik (`updateMany where IN_PROGRESS`). Rasm/audio o'quvchiga faqat urinish boshlangandan keyin.
- **Natija sinxroni:** har topshirishdan keyin eng yaxshi urinish `AssignmentSubmission` ga yoziladi (1-10 ball,
  A'lo/Yaxshi/Qoniqarsiz) — eski sahifa, Telegram bot va AI vositalari shu yozuvni o'qiydi. `showScore=false`
  bo'lsa o'quvchi/ota-ona ballni ko'rmaydi (`/api/assignments`, `social-tools.ts` ham yashiradi).
- **API:** `POST /api/exams`, `GET|PATCH /api/exams/[id]` (konstruktor), `GET|POST /api/exams/[id]/attempts`
  (holat / boshlash), `GET /api/exams/[id]/results`, `GET|PATCH /api/exams/attempts/[attemptId]` (ko'rish /
  avtosaqlash), `POST /api/exams/attempts/[attemptId]/submit`, `POST /api/exams/upload`; media:
  `/api/files/quiz-image/[questionId]`, `/api/files/quiz-audio/[sectionId]`. Eski
  `POST /api/assignments/[id]/submit` QUIZ uchun endi 409 qaytaradi.
- **Huquqlar:** yaratish/natijalar — `assignments:manage` (TEACHER faqat o'z guruhi, ADMIN/MANAGER markaz).
  STUDENT — o'z guruhidagi test. PARENT — bog'langan farzand natijasi, faqat o'qish.
- **UI:** `src/components/exam/` (ExamBuilder, ExamTaker, ExamResults, ExamReview), "Vazifalar" sahifasidan
  ochiladi. O'quvchilar yechgan test savollari qulflanadi (sozlamalar o'zgaradi).
- **Kod:** sof mantiq `src/lib/exam.ts`, DB `src/lib/exam-service.ts`, HTTP yordamchilar `src/lib/exam-http.ts`.
- **Ochiq nuqtalar:** audio fayl 5 MB gacha (bazada), Range so'rovlari yo'q; Excel importi faqat A-D savollar;
  qo'lda baholanadigan (esse) savol turi yo'q.

### 11. Rollar va faollik tarixi (4-bosqich)

- **Huquqlar matritsasi:** bo'lim × amal (Ko'rish / Qo'shish / Tahrirlash / Arxivlash). Bo'limlar va har
  bo'limda ma'noli amallar `src/lib/access-core.ts` dagi `SECTIONS` da (leads, students, staff, groups,
  courses, attendance, finance, debtors, salaries, messages, tests, kpi, orders, chat, reports, branches,
  ai, aiChat, settings, audit). Yozish amali belgilansa "Ko'rish" avtomatik qo'shiladi.
- **Standart = eski huquqlar:** 8 ta rolning standart matritsasi eski `ROLE_PERMISSIONS` jadvalidan
  (`deriveDefault`) aynan hosil qilinadi, jumladan alohida qoidalar: kurslar/xonalar `groups:manage`,
  ish haqini ko'rish ADMIN/MANAGER/ACCOUNTANT/RECEPTION, boshqarish ADMIN/MANAGER/ACCOUNTANT, AI chat
  ADMIN + MARKETER, markaz sozlamalari va faollik tarixi faqat ADMIN, xodim qo'shish faqat ADMIN/MANAGER.
  Tekshiruv: 8 rol × 84 endpoint (672 so'rov) o'zgarishdan oldin va keyin bir xil 200/403.
- **Yagona tekshiruv:** `src/lib/permissions.ts` → `getAccess(user)`, `can(user, section, action)`,
  `rolesUserCanManage(user, action)`. Tartib: faol maxsus rol (shu markaz) → markazning o'rnatilgan rol
  sozlamasi (`role_permissions`, saqlanmagan bo'lim standartda qoladi) → standart. ADMIN har doim to'liq
  (qulflanmaydi), STUDENT/PARENT o'zgarmaydi (portal eski `hasPermission` bilan). So'rov ichida
  `React.cache` + WeakMap bilan bir marta o'qiladi; baza xatosida ruxsat berilmaydi. Scoping o'zgarmagan:
  o'qituvchi faqat o'z guruhlari, o'z ish haqi qatori; hamma joyda `centerId` sessiyadan.
- **Jadvallar (additive):** `role_permissions` (markaz + rol UNIQUE, `permissions` JSON),
  `custom_roles` (nom, `baseRole` namuna, `permissions`, `archivedAt`), `users.custom_role_id` (nullable,
  rol o'chsa NULL), `audit_logs`.
- **Sozlamalar → Rollar** (`/dashboard/settings/roles`, faqat ADMIN, API `GET|PUT|DELETE|POST|PATCH
  /api/roles`): o'rnatilgan xodim rollari (MANAGER, RECEPTION, MARKETER, ACCOUNTANT, TEACHER) matritsasini
  tahrirlash va standartga qaytarish; maxsus rol yaratish (bo'sh yoki namunadan nusxa), nomini o'zgartirish,
  arxivlash/tiklash. Maxsus rol Foydalanuvchilar → tahrirlash formasida biriktiriladi (faqat ADMIN, faqat
  xodimga, ADMIN'ga emas). Arxivlangan rolga biriktirilgan xodim asosiy rol huquqi bilan ishlaydi.
  Foydalanuvchi qo'shish/tahrirlash: eski ierarxiya saqlangan (MANAGER ADMIN/MANAGER yarata olmaydi),
  matritsa `students.*` / `staff.*` orqali toraytiradi yoki kengaytiradi.
- **Menyu:** `DashboardShell` `access` matritsasini oladi va bo'limlarni shu bo'yicha ko'rsatadi.
  Sozlamalar sahifasidagi admin bo'limlari (bot, SMS, hisob-kitob) UI'da hali `role === 'ADMIN'` bilan
  ko'rsatiladi; API'lari `settings.edit` ni tekshiradi.
- **Faollik tarixi** (`/dashboard/audit`, `GET /api/audit`, `audit.view` huquqi: standart faqat ADMIN,
  boshqa rolga matritsada berish mumkin): filtrlar xodim, bo'lim, amal, sana oralig'i (Toshkent kuni),
  qidiruv; sahifalash (≤ 100); qatorni bosganda "Oldin → Keyin".
- **Yozish:** `src/lib/audit.ts` → `audit(actor, {section, action, entityType, entityId, summary, before,
  after})`. Farq (`diffFields`, `src/lib/audit-core.ts`, testlar `audit.test.ts`) chaqiruv paytida
  hisoblanadi, bazaga `after()` da yoziladi; xato so'rovni buzmaydi (faqat log). O'zgarishsiz UPDATE
  yozilmaydi. Maxfiy kalitlar (parol, hash, token, secret, sealed, apiKey, cookie, otp, pin, passport...)
  so'z bo'yicha aniqlanadi va qiymat o'rniga `[yashirin]` yoziladi. Yoziladigan joylar: to'lov/xarajat
  (qo'shish, o'zgartirish, o'chirish), hisob (qo'lda, bekor qilish, qaytarish, muzlatish, individual narx,
  avtomatik hisoblash), qarzdor izohi, guruh (yaratish, o'zgartirish, o'chirish, qo'shish, ko'chirish,
  chiqarish), kurs, lid, filial, foydalanuvchi (yaratish, o'zgartirish, faolsizlantirish, parol — qiymatsiz),
  ish haqi stavkasi va to'lovi, SMS shablon/qoida/yuborish, markaz va bot/kanal/SMS sozlamalari,
  test (imtihon) yaratish/o'zgartirish, rollar, xodim kirishi (LOGIN).
- **Ochiq nuqtalar:** xonalar, davomat, vazifa baholash, buyruq/KPI va Excel importi hali audit
  qilinmaydi. Huquq o'zgarishi joriy sahifada emas, keyingi so'rovda kuchga kiradi. Audit jadvalini
  tozalash (saqlash muddati) yo'q.
### 12. Dizayn tizimi (6-bosqich, `stage6`)

To'liq ko'rik, topilgan muammolar va kontrast jadvali: `docs/design-review.md`.

**Tokenlar.** Hammasi `src/app/globals.css` da: `:root` (yorug') va `[data-theme="dark"]` (qorong'i)
CSS o'zgaruvchilari, `@theme inline` ularni Tailwind ranglariga aylantiradi.
- Sirtlar: `bg-canvas` (sahifa foni), `bg-surface` (kartochka), `bg-surface-2` (jadval sarlavhasi,
  hover), `bg-surface-3`/`bg-surface-4` (kulrang bloklar, chiziqlar).
- Matn: `text-fg` (asosiy), `text-fg-2` (ikkinchi darajali), `text-muted` (izoh; oq fonda 5.7:1).
  `text-slate-400` kabi xom kulranglarni ishlatmang.
- Chegaralar: `border-border`, `border-border-subtle`, `border-border-strong`. Maydonlarda
  `border-border` avtomatik `--input-border` ga (≥3:1) almashadi.
- Rang oilalari: `primary`, `success`, `warning`, `danger`, `info`. Har birida `bg-X` (to'q, ustida
  `text-white`), `bg-X-hover`, `text-X-ink` (oq/soft fonda matn), `bg-X-soft` (och fon),
  `border-X-line`. Masalan, xato bloki: `bg-danger-soft text-danger-ink border-danger-line`.
- Boshqa: `ring` (fokus), `bg-overlay` (modal orqasi), `shadow-card`, `shadow-pop`,
  `rounded-control` (0.75rem), `rounded-card` (1rem).
- Yangi rang kerak bo'lsa, ikkala blokka ham qiymat qo'shing va `docs/design-review.md` dagi
  jadval uchun kontrastni tekshiring (matn ≥4.5:1, chegara/halqa ≥3:1).

**Komponentlar** (`src/components/ui/`):
- `Button` (`primary | secondary | ghost | danger | success | soft`, `sm | md | icon`, `loading`,
  `icon`); `<Link>` uchun `buttonClass({ variant, size })`. Faqat ikonkali tugmaga `aria-label` majburiy.
- `Card`, `CardHeader`; `PageHeader` / `PageTitle` (sahifa sarlavhasi, ikonka, `tone`).
- `StatCard` + `StatGrid` (KPI), `Badge` / `StatusPill` (`tone`: neutral, primary, success,
  warning, danger, info).
- `Field` (yorliq + hint + xato, `id` avtomatik), `Input`, `Select`, `Textarea`, `inputClass`;
  `SearchInput` (`label` majburiy) va `FilterBar`.
- `Table`, `THead`, `TH` (`scope="col"`), `TD`, `TableEmpty`, `TableLoading`; `EmptyState`
  (standart matn: "Hozircha ma'lumot yo'q"); `Skeleton`, `PageSkeleton` (`loading.tsx` uchun).
- `Tabs` (`role="tab"`, ←/→/Home/End), `Modal` (Esc, fokus tuzog'i, fokusni qaytaradi),
  `FormModal`, `ConfirmDialog`, `RowActions`.

**Mavzu.** `ThemeToggle` header'da (va kirish sahifalarida): yorug' → qorong'i → tizim.
Tanlov `localStorage` dagi `lxcrm-theme` kalitida; `system` bo'lsa `prefers-color-scheme` ishlaydi.
`src/app/layout.tsx` `<head>` dagi kichik skript (`themeInitScript`, `src/components/ui/theme.ts`)
birinchi chizishdan oldin `<html data-theme>` ni qo'yadi, shuning uchun miltillash bo'lmaydi.
Qorong'i rejim uchun alohida `dark:` klass yozish shart emas: tokenlar o'zi almashadi.
Kerak bo'lsa `dark:` varianti `data-theme="dark"` ga bog'langan.

**Yangi sahifa qo'shish.**
1. `src/app/dashboard/<bo'lim>/page.tsx` (ruxsat tekshiruvi boshqa sahifalardagidek) va client
   komponent `src/components/<Nom>Manager.tsx`.
2. Tepada `<PageTitle title="..." description="..." icon={...} />` (amallar bilan bo'lsa
   `PageHeader actions={...}`), keyin kerak bo'lsa `StatGrid` + `StatCard`, so'ng `FilterBar`
   ichida `SearchInput`/`Select`.
3. Ro'yxat: `Card` ichida `Table` yoki kartochkalar; bo'sh bo'lsa `EmptyState`/`TableEmpty`
   (o'zbekcha matn), yuklanayotganda `TableLoading` yoki `Skeleton`.
4. `loading.tsx`: `export default function Loading() { return <PageSkeleton stats={0} /> }`.
5. Har bir maydonda yorliq (`Field` yoki `aria-label`), xato blokida `role="alert"`.
6. Menyuga qo'shish `src/components/DashboardShell.tsx` dagi `navItems` massivi orqali (ruxsat
   shartlari o'sha yerda).
7. Faqat tokenlar: `bg-white`, `text-slate-*`, `bg-blue-*` kabi xom ranglar yozmang (dashboard
   banner gradientlari bundan mustasno).

### 7. AI provayderlari (`src/lib/llm/`)
- Qatlam: `types.ts` (umumiy turlar), `providers.ts` (adapterlar: Gemini, DeepSeek, OpenAI, Claude),
  `router.ts` (marshrut, navbat, funksiya sikli). Tarmoq chaqiruvlari faqat `providers.ts` da.
- Tartib (`ROUTES`), maqsad va murakkablik bo'yicha. Oddiy savol: Gemini birinchi, keyin DeepSeek,
  OpenAI, Claude. Murakkab: Claude birinchi. Provayder xato bersa (kalit, limit, tarmoq, timeout)
  keyingisiga avtomatik o'tadi. Kaliti yo'q provayder o'tkazib yuboriladi. Hammasi ishlamasa `AiUnavailableError`.
- Maqsadlar: `chat` (assistant), `agent` (ijtimoiy agent, funksiyalar), `content` (AI chat matni),
  `image` (rasm, hozircha faqat Gemini).
- Gemini: `LXCRM_GEMINI_KEY` yoki `GEMINI_API_KEY`. `AQ.` bilan boshlanadigan kalit (Vertex Express)
  generativelanguage da 400/401/403 bersa, aiplatform ga o'tadi.
- Claude adapteri funksiya chaqiruvini qo'llamaydi, shuning uchun agent marshrutiga kirmaydi.
- Yangi provayder: `providers.ts` dagi `ADAPTERS` ga adapter, `router.ts` dagi `ROUTES` ga nom.
  Yangi maqsad (video, buxgalteriya, chatbot): `types.ts` dagi `Purpose` ga nom va `ROUTES` ga qator.
- Test: `src/lib/llm-router.test.ts` (marshrut tartibi, xatoda o'tish, kalitsiz o'tkazish, funksiya sikli,
  Gemini `AQ.` fallback, DeepSeek so'rov shakli, bo'sh javob). Production'da DeepSeek kaliti qabul
  qilindi, lekin javob bo'sh chiqdi: ehtimoliy sabab DeepSeek V4 ning fikrlash rejimi (`reasoning_content`
  max_tokens ni yeydi; hali haqiqiy so'rovda tasdiqlanmagan). Endi DeepSeek uchun `thinking: disabled` yuboriladi, bo'sh javob xato hisoblanib
  keyingi provayderga o'tiladi. Tuzatishdan keyin haqiqiy so'rov bilan tekshirish kerak.

## Environment variables (Vercel)
- `BILLING_AUTO_CHARGE`: `1` bo'lsa avtomatik hisoblash yoqiladi; bo'sh bo'lsa o'chiq.
- `CRON_SECRET`: cron himoyasi (`/api/cron/content-publish`, `/api/cron/charges`, `/api/cron/messages`).
- `SMS_DRY_RUN`, `ESKIZ_EMAIL`, `ESKIZ_PASSWORD`, `ESKIZ_FROM`, `ESKIZ_API_BASE`: SMS (8-bo'lim).
- `APP_URL`: ochiq manzil (rasm URL'lari uchun, Telegram/Meta shu yerdan oladi).

| Variable | Needed for |
|---|---|
| `DATABASE_URL` | Everything. It must also be set for Preview, otherwise preview builds fail with P1012. |
| `JWT_SECRET` | Session tokens. |
| `ENCRYPTION_KEY` | Encrypting bot tokens. Do not change it later: saved tokens become unreadable and admins must reconnect their bots. |
| `APP_URL` | The public https URL, used for OAuth redirects and webhooks. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` | The platform bot, only for "sign in with Telegram". Center bots work without it. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in. Redirect URI: `<APP_URL>/api/auth/google/callback`. Disabled unless `GOOGLE_SIGNIN_ENABLED=1` (routes) and `NEXT_PUBLIC_GOOGLE_SIGNIN=1` (button). |
| `PLANS_ENABLED` | Tariffs are on by default. `0` turns them off: `getCenterPlan` returns unlimited Premium and new centers get no plan. |
| `PLAN_PRICE_STANDARD`, `PLAN_PRICE_PREMIUM`, `TRIAL_DAYS` | Plan prices (so'm/month) and new-center trial days. |
| `PLATFORM_ADMINS` | Comma list of phones/emails of the platform owner(s): `/dashboard/platform`, confirming invoices. |
| `PLATFORM_SUPPORT_TELEGRAM` | Payment contact shown on the plan page. |
| `RESEND_API_KEY` or `SMTP_HOST` (+ `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`), `EMAIL_FROM` | Sending password reset emails. |
| `GEMINI_API_KEY` (or `LXCRM_GEMINI_KEY`) | Gemini, the first provider. Optional: `GEMINI_MODEL` (default `gemini-2.5-flash`), `IMAGE_MODEL` (default `gemini-2.5-flash-image`). |
| `DEEPSEEK_API_KEY` | DeepSeek, the second provider. Optional: `DEEPSEEK_MODEL` (default `deepseek-v4-flash`), `DEEPSEEK_API_BASE`. |
| `OPENAI_API_KEY` | OpenAI, the third provider. Optional: `OPENAI_MODEL` (default `gpt-4.1-mini`), `OPENAI_API_BASE`. |
| `ANTHROPIC_API_KEY` | Claude, first for complex requests. Optional: `ANTHROPIC_MODEL` (default `claude-haiku-5-5`), `ANTHROPIC_API_BASE`. |

## Password reset and rate limiting

- Pages: `/forgot-password` (linked from `/login` via "Parolni unutdingizmi?") and `/reset-password?token=...`.
- APIs: `POST /api/auth/forgot-password` and `GET` / `POST /api/auth/reset-password`.
- Security details (`src/lib/password-reset.ts`, `src/lib/rate-limit.ts`, `src/lib/mailer.ts`):
  - Tokens are 32 random bytes (`hex`); only the SHA-256 hash (`tokenHash`) is stored in `PasswordResetToken`, valid for 30 minutes and single-use (consumed atomically).
  - Token hash verification uses `sameSecret` (timing-safe compare).
  - Forgot-password always returns the same generic HTTP 200 message to prevent email enumeration; links go to email (Resend or SMTP) and, if `user.telegramId` is linked, via Telegram (`notifyPasswordReset`).
  - New passwords require >= 8 chars, no whitespace, and both uppercase and lowercase letters.
  - `User.sessionVersion` (nullable `Int?`, `null` treated as `0`) is embedded in JWT (`sv`) and incremented on password reset/change, revoking all previous sessions; `/dashboard` redirects revoked cookies to `/login?expired=1` where `src/proxy.ts` clears `crm_token`.
  - DB-backed rate limiting (`RateLimitBucket`) protects login, register, forgot-password, and reset-password endpoints.

## State and known open points

- The Telegram flows were tested against a mock Telegram server only, not real Telegram yet.
- Users who linked Telegram through the platform bot must press Start once in their center's
  new bot, or messages will not reach them (password reset falls back to platform bot if center bot fails).
- Ideas not done yet:
  - full CI test suite;
  - a test for the Google flow with real credentials;
  - multi-language UI (`uz` / `ru` / `en`).


## Telegram registration, tariffs, AI agent (Dec 2026, branch feature/telegram-tariffs-agent)

- **Telegram registration**: `/start <token>` for an unknown Telegram ID asks for the contact
  (`request_contact`); `completeRegistration` in `src/lib/telegram-bot.ts` stores the phone on
  `TelegramLoginRequest.phone` and confirms. `status/route.ts` → `registerByPhone`: links an existing
  user with that phone; it creates an ADMIN only for purpose `register` (the register page's button,
platform bot only). Purpose `login` never creates anything: an unknown phone gets "not registered,
contact your admin" both in the bot and on the site.
- **Tariffs**: pure rules `src/lib/plans.ts` (+ tests), DB helpers `src/lib/plan-service.ts`
  (`featureBlock`, `limitBlock` return 402 `{planLimit:true}`), `/api/settings/plan`,
  `/api/platform/invoices[/id]`, pages `/dashboard/settings/plan`, `/dashboard/platform`.
  `Center.plan` null = pre-tariff center = Premium (LEGACY). Kill switch `PLANS_ENABLED`.
  Rules agreed with the owner on 2026-12-15.
- **AI agent**: one decision function `decideAgent` (`src/lib/agent-gate.ts`, tests), DB wrapper
  `agentGate` (`src/lib/agent-runtime.ts`) that also records `AgentChat`. Used by the Telegram bot
  (TG_BOT), groups (TG_GROUP, `Center.aiGroupMode`), Telegram Business (TG_BUSINESS,
  `TelegramBusinessConnection`, owner message pauses the chat for `aiOwnerPauseMin`) and Meta
  `handleInbound`. Settings API `/api/ai-agent`, chat API `/api/ai-agent/chats/[id]`, page `/dashboard/ai-agent`.
  `Center.aiInstructions` is appended to every agent prompt below the safety rules.
  Webhooks now subscribe to `BOT_ALLOWED_UPDATES` (message, business_connection, business_message);
  existing center bots need "Botni yangilash" once (POST `/api/ai-agent` `{action:'refresh_webhook'}`).
  MTProto userbots were rejected: they need an always-on process (not Vercel) and risk account bans.
- **New channels**: `src/lib/channels/registry.ts` lists sources; VOICE (AI call center) is planned only.
- **Center bot sign-in**: `/login?markaz=<slug>` → `SocialButtons` reads `markaz`, `/api/auth/telegram/center`
  (public name + bot username), `start` route uses `centerBot(center.id)` (falls back to the platform bot).
  `status` route `botMismatch`: a center bot only signs in its own center's users; the platform bot sends
  non-ADMIN users whose center has its own bot to that bot (`ownCenterBotFor`, `centerLoginPath` in `src/lib/telegram.ts`).
  Settings → center bot section shows the login link (`loginUrl` from GET `/api/settings/telegram-bot`).

## Payment receipts / Xprinter (Dec 2026, branch feature/xprinter-receipts)

- `Receipt` model (`receipts` table): one per payment (`payment_id` unique, SET NULL if the payment is deleted so the
  receipt stays in history), `number` sequential per center (`@@unique([centerId, number])`, retry on P2002),
  `data` JSON snapshot of what was printed, `printCount`/`lastPrintedAt`.
- `POST /api/finance` (type payment) creates the receipt right away (`src/lib/receipts.ts` → `ensureReceipt`) and returns
  `{ payment, receipt }`. A receipt error never fails the payment.
- `GET/POST /api/receipts` (history search / ensure a receipt for an older payment), `GET/POST /api/receipts/[id]`
  (print data / mark printed). All require `finance` view and filter by centerId.
- Printing is browser-only: `src/lib/receipt-core.ts` (pure, tested) builds an 80mm HTML document, and
  `src/lib/receipt-print.ts` prints it from a hidden iframe. Auto-print after a payment is a per-computer setting in
  localStorage (`lxcrm.autoReceipt`). For printing with no dialog, Chrome runs with `--kiosk-printing` and the Xprinter
  is the default printer (steps are shown in Moliya → Cheklar → "Printerni sozlash").

## Superadmin panel (/superadmin)
- Separate area outside /dashboard, own cookie `lx_superadmin` (JWT typ=superadmin, 12h, sameSite strict). CRM `crm_token` never grants superadmin API access and a superadmin token is rejected as a CRM session (`src/lib/session.ts`, tests in `session.test.ts`).
- Sign-in only via the platform Telegram bot: `/api/auth/telegram/start` with `purpose: 'superadmin'`; the bot always asks for the user's own contact, and `/api/auth/telegram/status` issues the cookie only if that phone is in `PLATFORM_ADMINS`. Each request re-checks `PLATFORM_ADMINS`, so removing a number revokes access at once.
- `requirePlatformAdmin()` / `getSuperadmin()` in `src/lib/platform-auth.ts` gate every `/api/platform/*` route.
- Centers: list with owner, user counts, last activity (center.lastActiveAt, users.lastSeenAt, audit, payments), plan, status. Actions: block / unblock / schedule delete (blocks at once, `deleteAfter` = +30 days) / restore / set plan without payment / permanent delete (only after `deleteAfter`, slug typed to confirm, cascades). A center whose user is in PLATFORM_ADMINS is protected.
- Blocked or pending-delete centers: login, Telegram login, Google callback and existing sessions are refused; the AI agent stops replying.
- Users: deactivate (also bumps sessionVersion) / reactivate; platform admins cannot be deactivated.
- Every action, invoice approval and superadmin login is written to `platform_logs` (no FK, survives center deletion).
- `/dashboard/platform` redirects to `/superadmin`; the dashboard menu item "Superadmin" links there for PLATFORM_ADMINS users.

## Yordam bo'limi va birinchi kirish yo'l-yo'rig'i (Dec 2026, branch feature/help-center)
- `/dashboard/help` (menyuda «Yordam», hamma rol uchun): rolga va huquq matritsasiga mos maqolalar, qidiruv,
  kategoriyalar, `#maqola-id` bilan to'g'ridan-to'g'ri ochish. Komponent `src/components/HelpCenter.tsx`.
- Birinchi kirish ko'rsatmasi `src/components/WelcomeTour.tsx` (DashboardShell ichida): rolga qarab 4-6 qadam,
  bir marta chiqadi. Ko'rilgani brauzerda saqlanadi (localStorage `lx_tour_v1:<userId>`), baza o'zgarmagan.
  Yordam sahifasidagi «Yo'l-yo'riqni qayta ko'rish» tugmasi `lx:open-tour` hodisasi bilan qayta ochadi.
  Hamma yana ko'rishi kerak bo'lsa: `TOUR_VERSION` ni oshiring.
- Barcha matn `src/lib/help-content.ts` da (sof modul, testlari `help-content.test.ts`). Matnlar UI'dagi tugma
  nomlariga mos: tugma nomi o'zgarsa, shu faylni ham yangilang. Maqola `needs` bo'yicha xodimga faqat
  huquqi bor bo'limlar uchun ko'rinadi. Video: maqolaga `videoUrl` qo'shing (YouTube embed sahifa ichida chiqadi).

### Eski (boshlang'ich) qarzlar
- Markaz LXCRM'ga o'tganda o'quvchilarning avvalgi qarzini kiritadi. Jadval o'zgarmagan: eski qarz
  `Charge` yozuvi, `kind = 'OPENING'`, `groupId = null` (shuning uchun o'qituvchi maoshidagi tushumga
  kirmaydi), `period/periodStart` = qarz sanasi, `source` = `MANUAL` (bittadan) yoki `IMPORT` (Excel).
  To'lovlar uni boshqa hisoblar kabi yopadi; bekor qilish oddiy "Hisobni bekor qilish" orqali.
- Kim: faqat ADMIN va Moliya "qo'shish" huquqi bilan (`src/lib/opening-debt-access.ts`).
- Bittadan: O'quvchi profili → "Eski qarz qo'shish" (`POST /api/students/[id]/billing`,
  `action: 'openingDebt'`, `{ amount, date?, note? }`). Shu summadagi faol eski qarz bo'lsa 409.
- Excel/CSV: Qarzdorlar sahifasi → "Eski qarzlarni yuklash". `GET /api/finance/opening-debts` shablon,
  `POST` (FormData `file`, `mode=preview|save`, `expected`). preview saqlamaydi; save faylni qayta
  tekshiradi va `expected` (to'g'ri qatorlar soni) mos kelmasa 409. Moslash: telefon (oxirgi 9 raqam),
  telefon bo'lmasa to'liq ism (faqat bitta mos kelsa). Sof mantiq va testlar: `src/lib/opening-debt.ts`.
- Qarzdorlar ro'yxatida "shundan eski qarz" ko'rsatiladi (`listDebtors().rows[].openingDebt`).

### O'quvchi ID (masalan GL4821)
- Har bir o'quvchiga markaz nomining bosh harflari + tasodifiy 4 xonali raqam beriladi
  (`src/lib/student-code-core.ts` sof mantiq, `src/lib/student-code.ts` baza).
- Prefiks birinchi ID berilganda `Center.studentCodePrefix`ga yoziladi va keyin o'zgarmaydi
  (markaz nomi o'zgarsa ham). "markaz", "o'quv", "NTM" kabi so'zlar hisobga olinmaydi.
- 4 xonali raqamlarning 90% band bo'lsa, yangilari 5 xonali bo'ladi.
- Noyoblik `student_code_registry` jadvalida (birlamchi kalit: markaz + ID). `users` jadvaliga
  unique qo'shilmagan, chunki mavjud jadvalga unique qo'shish build'dagi `prisma db push`ni
  `--accept-data-loss` so'rab to'xtatadi. Reestr yozuvi o'quvchi o'chirilsa ham qoladi, ID qayta berilmaydi.
- ID qo'shilganda beriladi (`/api/users` POST, Excel import) va ID'siz o'quvchilarga
  `ensureStudentCodesSafe(centerId)` orqali avtomatik (Foydalanuvchilar, Qarzdorlar, profil, eski qarz importi).
- Qidiruv: Foydalanuvchilar va Qarzdorlar ro'yxatida ID bo'yicha ("gl 4821" ham ishlaydi).
  Eski qarz Excel shablonida birinchi ustun `ID` (ixtiyoriy, eng ustun moslash).

## EXXO yangilash (Dec 2026, branch claude/confident-wozniak-0zb2pb)

Mahsulot nomi endi **EXXO CRM** (production `https://crm.exxo.uz`, Vercel loyihasi `crm-amber-omega`).
20 bosqichli yangilash ishi bosqichma-bosqich olib borilmoqda. Barcha hujjatlar `docs/`da:

- [`EXXO_UPGRADE_AUDIT.md`](./EXXO_UPGRADE_AUDIT.md): har bir imkoniyatning holati (IMPLEMENTED / PARTIALLY IMPLEMENTED /
  MISSING / REQUIRES VERIFICATION / BUG / NEEDS REFACTORING) va topilgan xatolar F-01…F-15.
- [`EXXO_UPGRADE_PLAN.md`](./EXXO_UPGRADE_PLAN.md): ish qoidalari, bosqichlar jadvali (holat ustuni), rollback.
- [`EXXO_FINANCE_RULES.md`](./EXXO_FINANCE_RULES.md): balans formulasi, narx ustuvorligi, kassa va hisoblangan foyda ta'rifi.
- [`EXXO_TEST_RESULTS.md`](./EXXO_TEST_RESULTS.md), [`EXXO_CHANGELOG.md`](./EXXO_CHANGELOG.md).

Qoidalar (agent uchun):
- `main`ga birlashtirish va production'ga chiqarish faqat foydalanuvchining aniq ruxsati bilan. PR ochilmaydi, so'ralmasa.
- Sxema o'zgarishi faqat qo'shimcha (yangi jadval, nullable/default ustun, yangi enum qiymati). `prisma db push --accept-data-loss`
  ishlatilmaydi. Vercel har bir build'da (Preview ham) `prisma db push` qiladi.
- Mahalliy tekshiruv izolyatsiyalangan bazada: `createdb exxo_upgrade`, so'ng `DATABASE_URL=postgresql://…/exxo_upgrade npx prisma db push`
  va `DATABASE_URL=… npx next build`. Production bazasiga ulanilmaydi. Yangi checkout'dan keyin `npx prisma generate`.
- Har bosqich: testlar (`npm test`), `npx tsc --noEmit`, `npx eslint`, alohida commit, hujjatlar yangilanadi.

Bosqichlar holati (har bosqich tugagach yangilanadi):
- Phase 0 (audit, hujjatlar, bazaviy tekshiruv): bajarildi. Bazaviy: 214/214 test, tsc, eslint, build muvaffaqiyatli.
- Phase 1 (narx manbasi, narx xavfsizligi va tarixi, kassa va hisoblangan foyda hisoboti): bajarildi. 295/295 birlik testi,
  tsc, eslint, build, 91/91 HTTP integratsiya, 38/38 brauzer tekshiruvi (izolyatsiyalangan bazada). Production'ga chiqarilmagan,
  `main`ga birlashtirilmagan. Qoldirilgan: to'lov/xarajat/oylik formalaridagi pul maydoni, "LXCRM" matnlari (Phase 19).
- Phase 2 (to'lov oynasi va qidiruv, usullar/maqsadlar, bo'lib to'lash, qaytarish tarixi va cheki, bekor qilish, takrordan himoya): bajarildi.
  340/340 birlik testi, tsc, eslint, build (`prisma db push` `--accept-data-loss`siz), 156/156 HTTP integratsiya (parallellik, tenant,
  ruxsat, Excel), 91/91 Phase 1 regressiyasi, 40/40 brauzer tekshiruvi (izolyatsiyalangan bazada). Production'ga chiqarilmagan,
  `main`ga birlashtirilmagan.
- Phase 3 (o'quvchilar bo'limi): bajarildi. 433 birlik testi, 408 + 156 + 91 HTTP tekshiruv, brauzer tekshiruvi.
- Phase 4 (guruhlar va aqlli jadval): bajarildi. 459 birlik testi, tsc, eslint, build, 126 + 408 + 156 + 91 HTTP tekshiruv, 26 brauzer tekshiruvi (izolyatsiyalangan bazada).
- Phase 5 (kengaytirilgan hisoblash): bajarildi. 481 birlik testi, tsc, eslint, build, 81 + 126 + 408 + 156 + 91 HTTP tekshiruv, 25 brauzer tekshiruvi (izolyatsiyalangan bazada).
- Phase 6 (qarzdorlar CRM): bajarildi. 497 birlik testi, tsc, eslint, build, 97 + 81 + 126 + 408 + 156 + 91 HTTP tekshiruv, 25 brauzer tekshiruvi (izolyatsiyalangan bazada).
- Phase 7 (savdo CRM / lidlar): bajarildi. 511 birlik testi, tsc, eslint, build, 107 + 97 + 81 + 126 + 408 + 156 + 91 HTTP tekshiruv, 12 brauzer tekshiruvi (izolyatsiyalangan bazada).
- Phase 8…20: `EXXO_UPGRADE_PLAN.md` dagi jadvalga qarang. Keyingi: Phase 8 (sinov darslari).

### Phase 1 — keyingi agent uchun eslatmalar

Saqlanishi shart bo'lgan qoidalar:
- **Narx qoidalari yagona manbada:** `src/lib/pricing-rules.ts` (sof, `@/` importlarisiz). Forma, server va hisobot shu funksiyalarni
  chaqiradi; qoidani boshqa joyda takrorlamang. O'zgartirsangiz `pricing-rules.test.ts` ni yangilang.
- **Shubhali narx oqimi:** server `priceConfirmResponse` (`price-guard.ts`) orqali `409 { needsConfirm, priceWarnings }` qaytaradi;
  interfeys `PriceConfirmDialog` + `confirmPriceWarning: true` bilan qayta yuboradi. Yangi narx kiritadigan har bir route/forma shu
  oqimdan foydalansin. Tasdiq bayrog'i xavfsizlik chegarasi emas: `can()` va `centerId` tekshiruvlari doim alohida.
- **Narx tarixi:** `recordPriceChanges` (`price-history.ts`) kurs/guruh yaratish va o'zgartirish bilan bitta `$transaction` da chaqiriladi.
  Mavjud narxlar hech qachon avtomatik o'zgartirilmaydi.
- **Pul maydoni:** `MoneyInput` / `FormModal` `type: 'money'` (yoki `moneyIf`). Qiymat faqat raqamlar qatori ("260000"); yuborishdan oldin
  rejimga qarab `digitsOnly` qiling. To'lov oynasi (Phase 2) ham `MoneyInput` ishlatadi; xarajat va oylik formalari hali `type: 'number'`.
- **Hisobot:** `finance-report.ts` (sof) + `finance-report-service.ts` (DB, faqat o'qiydi). Eski `GET /api/finance` `summary` kalitlari
  o'zgarmasligi kerak (orqaga moslik). Kassa va hisoblangan foyda hech qachon aralashtirilmaydi.
- **Modal** `document.body` ga portal orqali chiziladi (sahifa o'ramidagi `animate-fade-in-up` `transform` tufayli `fixed` o'ramga bog'lanardi).
  Yangi to'liq ekran ko'rinishlar uchun ham shuni hisobga oling (imtihon ko'rinishlari Phase 11 da tekshiriladi).
- **"LXCRM" matnlari** (~44 ta) Phase 19 da almashtiriladi. Faqat ko'rinadigan matn; `lxcrm-jwt::` (JWT zaxira kaliti),
  `lxcrm-theme`, `lxcrm.autoReceipt`, `LXCRM_GEMINI_KEY` ga TEGILMASIN (sessiyalar yaroqsiz bo'ladi / sozlamalar yo'qoladi).

Tekshiruv tartibi (qo'lda, Phase 1 integratsiyasi `npm test` ga kirmaydi): `docs/EXXO_TEST_RESULTS.md` dagi "HTTP integratsiya" buyruqlari.
Yangi checkout yoki sxema o'zgargandan keyin `npx prisma generate`. `prisma format` ishlatilmaydi.

### Phase 2 — keyingi agent uchun eslatmalar

Saqlanishi shart bo'lgan qoidalar:
- **To'lov yaratish, qaytarish va bekor qilish faqat `src/lib/payment-service.ts` orqali** (`createPayment`, `refundPayment`, `voidPayment`).
  Route'lar faqat ruxsat va javob shaklini hal qiladi; boshqa joyda `prisma.payment.create/update/delete` chaqirmang. Qoidalar sof modullarda:
  `payment-rules.ts` (forma ham shuni chaqiradi) va `payment-methods.ts` (usul/maqsad katalogi, yorliqlar). Yangi usul yoki maqsad
  qo'shsangiz: enum (faqat qo'shimcha), katalog, testlar, hisobot yorlig'i.
- **To'lovni o'qiydigan har bir joy** `voidedAt: null` bilan filtrlaydi, balansga va daromadga faqat `purpose = TUITION` kiradi
  (`creditsTuition`, `affectsTuitionBalance`). Yangi so'rov yozsangiz shuni takrorlang. Phase 2 da barcha o'qish joylari tekshirildi
  (`billing-service`, `finance-report-service`, `kpi`, `excel/export`, `ai`, `social-tools`, `telegram-bot`, `platform/centers`, dashboard).
- **To'lov hech qachon o'chirilmaydi va pul maydonlari o'zgartirilmaydi** (`DELETE` 400, `PATCH` faqat `notes`). Tuzatish: sabab bilan
  bekor qilish (void) yoki qaytarish (`PaymentRefund`) va kerak bo'lsa qayta kiritish.
- **Idempotentlik:** to'lov va qaytarish so'rovi `idempotencyKey` bilan yuboriladi; server takrorda birinchi natijani qaytaradi
  (`PaymentRequestKey`, `PaymentRefund.idempotencyKey`). Takroriy to'lov ogohlantirishi `409 { duplicateWarning: true }`; interfeys shu
  kalit bilan `confirmDuplicate: true` yuboradi.
- **Chek raqami** `pg_advisory_xact_lock` bilan beriladi (`receipts.ts`); to'lov va qaytarish cheklari bitta ketma-ketlikda.
  `Receipt.refundId` ataylab UNIQUE emas.
- **`prisma db push` cheklovi:** mavjud jadvalga unique cheklov qo'shish (hatto yangi nullable ustunga ham) `--accept-data-loss` talab
  qiladi. Unique faqat yangi jadvalda (shuning uchun `PaymentRequestKey` alohida jadval).
- **Rollback xavfi:** `payments.method` / `payment_refunds.method` da `UZUM`/`OTHER` qiymati eski Prisma mijozini buzadi; SQL va tez
  qaytarish tartibi `EXXO_FINANCE_RULES.md` §5a oxirida.

Tekshiruv: `npm test` (340), `npx tsc --noEmit`, `npx eslint src scripts/integration`, izolyatsiyalangan bazada `npm run build`,
`scripts/integration/phase2-payments.mjs` (156) va `phase1-pricing-report.mjs` (91). Brauzer tekshiruvi vaqtinchalik Playwright skripti edi
(repoda yo'q): ssenariylari `EXXO_TEST_RESULTS.md` da. Mahalliy Postgres konteyner qayta ishga tushganda to'xtashi mumkin
(`pg_ctlcluster 16 main start`); `next start -p 3999` ni qayta ishga tushirish kerak.

Qoldirilgan (Phase 2): `paidAt` ni qo'lda tanlash (orqa sana), o'quvchi rasmi, chek oldindan ko'rish va chekda keyingi balans, to'lovni
boshqa o'quvchiga ko'chirish, haqiqiy Xprinter'da chop etish (REQUIRES VERIFICATION), xarajat/oylik formalaridagi pul maydoni (Phase 19).

### Phase 3 — keyingi agent uchun eslatmalar

Saqlanishi shart bo'lgan qoidalar:
- **Akademik holat (`User.studentStatus`) va hisob faolligi (`User.isActive`) mustaqil.** Holatni faqat `changeStudentStatus` (`student-service.ts`,
  `POST /api/students/[id]/status`) o'zgartiradi; kirish huquqini `/api/users` PATCH `isActive` boshqaradi. Arxivlash va bitirish uchun avval
  guruhlardan chiqish kerak (`leaveGroups: true` mavjud `leaveGroup` orqali hisoblarni to'g'rilaydi). Arxivlash sabab talab qiladi.
- **O'quvchi ID'si (`studentCode`) hech qachon o'zgartirilmaydi**; kirish uchun faqat telefon yoki email.
- **Profil ma'lumotlari:** asosiy (ism, telefon, email, tug'ilgan sana, `isActive`) mavjud `/api/users` PATCH orqali, profil maydonlari
  `/api/students/[id]` PATCH orqali (faqat yuborilgan maydonlar). `students` route'larining hammasi `requireStudent` ishlatadi:
  `centerId` bilan qidiradi, boshqa markaz o'quvchisi 404.
- **Bo'limlar:** ro'yxat va huquq jadvali `student-tabs.ts` (`TAB_NEEDS`), server `GET /api/students/[id]` javobida `tabs` beradi, UI shuni
  ko'rsatadi. Yangi bo'lim qo'shsangiz: `STUDENT_TABS`, `STUDENT_TAB_LABELS`, `TAB_NEEDS`, `StudentProfileView` ga panel va test.
  Lazy bo'limlar (`/api/students/[id]/tabs/[tab]`) o'qituvchiga faqat o'zi o'qitadigan guruhlar doirasida ma'lumot beradi.
- **Moliya UI takrorlanmaydi:** To'lovlar va Chegirmalar bo'limlari `StudentProfile` (`embedded`, `view`, `command`, `onChanged`) ni ishlatadi.
  Profil sarlavhasidagi tugmalar `BillingCommand` orqali oynani ochadi.
- **A'zolikni davom ettirish** — `resumeFreeze` (`billing-service.ts`), `cancelFreeze` esa muzlatishni butunlay bekor qiladi. Qoida:
  `EXXO_FINANCE_RULES.md` §5b. Filialga ko'chirish moliyaviy yozuvlarni o'zgartirmaydi.
- **Chop etish:** `printHtml` (`src/lib/print-html.ts`) bitta mexanizm (chek, kirish kartasi, shartnoma); Phase 16 hujjat generatori shuni kengaytiradi.
  Kirish kartasidagi parol faqat bitta javobda ko'rinadi, jurnalga va keshga tushmaydi.
- **Shartnoma raqami** markaz bo'yicha ketma-ket (SH-YYYY-NNNN, `createContractDocument`); shartnomani o'chirish `students: arxivlash` talab qiladi.
- **Qo'shimcha maydonlar** o'chirilmaydi, faolsizlantiriladi (eski qiymatlar saqlanadi). Qiymatlar `users.custom_fields` JSON'ida.
- **`prisma db push` cheklovi** (Phase 2 dagi kabi): mavjud jadvalga unique qo'shmang.
- **Rollback:** sxema faqat qo'shimcha; eski commit'ni qayta build qilmang (`db push` yangi ustun/jadvallarni tashlashga urinadi), Vercel'ning oldingi deploy'iga qayting.

Tekshiruv: `npm test` (433), `npx tsc --noEmit`, `npx eslint src`, izolyatsiyalangan bazada `next build`, `scripts/integration/phase3-students.mjs` (408),
`phase2-payments.mjs` (156), `phase1-pricing-report.mjs` (91); brauzer tekshiruvi vaqtinchalik Playwright skripti edi (ssenariylari `EXXO_TEST_RESULTS.md` da).
`next start` bola `next-server` jarayonini ochadi: qayta ishga tushirishdan oldin uni (`pgrep -f next-server`) o'chiring, aks holda eski build bilan test bo'ladi.

Qoldirilgan (Phase 3): shartnoma shablonini sozlamalarda tahrirlash va boshqa hujjat shablonlari (Phase 16), ketish sabablari katalogi va markaziy arxiv (Phase 17),
Imtihonlar/Ballar/Kutubxona bo'limlari (Phase 11/14/15), ommaviy amallar, ro'yxatda surat. Eslatma: manba kodida ~44 ta "LXCRM" yozuvi qoldi (F-16, Phase 19 da to'liq almashtiriladi).

### Phase 4 — keyingi agent uchun eslatmalar

Saqlanishi shart bo'lgan qoidalar:
- **Jadval manbasi `Group.scheduleJson`** (`{ "1": {start,end}, ... }`, ISO kun 1..7, yakshanba = 7). `Group.daysOfWeek/startTime/endTime` — hosila xulosa (`summarizeSchedule`), uni hisoblash (`billing-service`), Telegram bot, AI va portallar o'qiydi: guruhni saqlaganda har doim ikkalasini birga yozing. Eski formatdagi so'rov (`daysOfWeek/startTime/endTime`) `scheduleFromLegacy` orqali yangi jadvalga aylanadi. `scheduleJson` bo'sh eski guruhlar uchun `effectiveSchedule` xulosadan tiklaydi.
- **To'qnashuvlar serverda:** `checkGroupScheduleRules` (guruh yaratish/PATCH/nusxalash; takror nom, o'qituvchi/xona haftalik naqshi va sana oralig'i), `enrollGuard` (guruhga qo'shish/ko'chirish: yakunlangan guruh, sig'im, o'quvchi to'qnashuvi), `exceptionConflicts` (istisno yaratishda sana darajasida). Yangi yozish yo'lini qo'shsangiz shularni chaqiring.
- **Bitirish** — `academicStatus = GRADUATED` + `isActive = false` + `graduatedOn`; moliya va a'zolik tarixiga tegilmaydi. PATCH `academicStatus` faqat PLANNED/ACTIVE qabul qiladi (bitirish faqat `/graduate` orqali).
- **Kalendar** `expandGroup(group, from, to, exceptions, holidays)` ni ishlatadi (barcha 5 argument majburiy). Bekor qilingan/bayram/ko'chirilgan darslar ham qaytadi (`status !== 'SCHEDULED'`), lekin to'qnashuv hisobiga kirmaydi. O'qituvchi rolida faqat ikkala dars ham ko'rinadigan to'qnashuvlar qaytariladi (boshqa o'qituvchi guruhi nomi sizmasin).
- **Guruh profili bo'limlari:** `GROUP_TABS`, `GROUP_TAB_LABELS`, `GROUP_TAB_NEEDS` (`group-profile-service.ts`), server `GET /api/groups/[id]/profile` ko'rinadigan `tabs` ni beradi. Imtihonlar va Ballar — `GROUP_PLACEHOLDERS` (Phase 11/14 da haqiqiy ma'lumot bilan almashtiring).
- **Bayramlar:** `branchId = null` — butun markaz. Postgres'da NULL unique indeksda farqli hisoblanadi, shuning uchun markaz bayrami takrorini kodda tekshiramiz.
- **`prisma db push` cheklovi** (avvalgidek): mavjud jadvalga unique qo'shmang; unique faqat yangi jadvalda (`group_waitlist`, `holidays`).
- **Rollback:** sxema faqat qo'shimcha; eski commit'ni qayta build qilmang, Vercel'ning oldingi deploy'iga qayting.

Tekshiruv: `npm test` (459), `npx tsc --noEmit`, `npx eslint src`, izolyatsiyalangan bazada `next build`, `scripts/integration/phase4-groups.mjs` (126), `phase3-students.mjs` (408), `phase2-payments.mjs` (156), `phase1-pricing-report.mjs` (91); brauzer tekshiruvi vaqtinchalik Playwright skripti edi (ssenariylari `EXXO_TEST_RESULTS.md` da).

Qoldirilgan (Phase 4): istisnolarni Telegram bot/portal jadvali va davomat (`LessonSession`) bilan bog'lash, kalendarda sudrab ko'chirish, guruh profilidan to'g'ridan-to'g'ri tahrirlash tugmalari («Guruhlar» sahifasida), jadvalni Excel/PDF chop etish (Phase 10/16).

### Phase 5 — keyingi agent uchun eslatmalar

Saqlanishi shart bo'lgan qoidalar:
- **Davr hisoblari `PERIOD`** (`ensureCycles` in `billing-service.ts`): `period` = oyna boshi, `uniqueKey = C:<enrollmentId>:<boshlanish>`. Davr faqat `pricingType = MONTHLY` guruhlarda; `MONTH` (yoki bo'sh) bo'lsa eski `ensureMonthly` yo'li. Davr mantig'i sof `billing-cycles.ts` da (`windowAt`, `dueWindows`, `cycleAmount`, `resolveCycle`); DB bilan ishlash `billing-service.ts` da.
- **Ikki marta hisoblamaslik:** `ensureMonthly` va `ensureCycles` mavjud FAOL `MONTHLY`/`PERIOD` hisob bilan kesishgan oyna/oyni yozmaydi (`overlappingCharges`). Yangi hisob turini qo'shsangiz shu tekshiruvni unutmang. `reconcileCharge`, `reconcileStudentGroup`, `leaveGroup` `PERIOD` ni `MONTHLY` kabi qaytaradi (`refundTarget`).
- **Oldindan ko'rish va ishga tushirish — bitta kod yo'li:** `loadCtx(..., { dryRun: true })` hech narsa yozmaydi (`createAutoCharge` rejalashtirilgan hisobni `ctx.planned` ga qo'shadi). `runDueCharges`/`previewDueCharges` ni alohida nusxalamang.
- **Tranzaksiya:** hisob + boshlang'ich muzlatish qaytarishi `reconcileInTx` bilan bitta `$transaction`. Pul yozadigan yangi yo'l ham shunday bo'lsin.
- **Siyosat** `Center.billingPolicy` (JSON): `readPolicy` (lenient, buzuq qiymat = standart) va `parsePolicyInput` (qat'iy, API uchun). Siyosat o'zgarishi yozilgan hisoblarni qayta hisoblamaydi.
- **Fon ishlari:** yangi cron/qo'lda ish qo'shsangiz `runJob({ name, centerId, trigger, ... }, body)` bilan o'rang (`job-runs.ts`), `JOB_LABELS` ga nom qo'shing; qayta urinish kerak bo'lsa `RETRYABLE_JOBS` ga qo'shing va `POST /api/jobs/[id]/retry` da huquq/ishga tushirish tarmog'ini yozing. Ish idempotent bo'lishi shart. `job_runs` yozuvlari tahrirlanmaydi (faqat yakunlanganda holat belgilanadi).
- **Uzrli kelmaslik:** `Attendance.excused`; qaror `shouldBillAttendanceWithRules` da (siyosat + markazning `billAbsentLessons`). Davomat yozadigan boshqa yo'l (bot, portal) qo'shilsa `excused` ni uzating.
- **`prisma db push` cheklovi** (avvalgidek): mavjud jadvalga unique qo'shmang; `job_runs` yangi jadval. Rollback: davrli guruhlarni avval "Kalendar oy"ga qaytaring; eski commit'ni qayta build qilmang, Vercel'ning oldingi deploy'iga qayting.

Tekshiruv: `npm test` (481), `npx tsc --noEmit`, `npx eslint src`, izolyatsiyalangan bazada `next build`, `scripts/integration/phase5-billing.mjs` (81), `phase4-groups.mjs` (126), `phase3-students.mjs` (408), `phase2-payments.mjs` (156), `phase1-pricing-report.mjs` (91). Brauzer tekshiruvi vaqtinchalik Playwright skripti edi (ssenariylari `EXXO_TEST_RESULTS.md` da).

Qoldirilgan (Phase 5): imtiyozli kunni qarzdorlik tasnifiga ulash (Phase 6 — `dueDate(periodStart, graceDays)` tayyor), `job_runs` saqlash muddati/tozalash, post joylash ishini qayta urinish, avtomatik hisoblashni (`BILLING_AUTO_CHARGE`) production'da yoqish qarori (foydalanuvchida), davr turini almashtirganda chegaradagi hisoblanmagan oraliqni ko'rsatuvchi ogohlantirish.

### Phase 6 — keyingi agent uchun eslatmalar

Saqlanishi shart bo'lgan qoidalar:
- **Qarz yoshi** sof `debt-aging.ts` da (`allocateDebt` FIFO, `debtAge`, `chargeDue`, `summarizeAging`); DB bilan ishlash `debt-collection-service.ts` da. Qarz miqdori manbai o'zgarmagan: `getBalances` (−balans). Qoldiq eng eski hisobdan yopiladi; hisob muddati = `periodStart` + `Center.billingPolicy.graceDays` (`readPolicy`). Balans formulasini CRM'ga ko'chirmang.
- **CRM moliyaviy yozuvlarni o'zgartirmaydi:** faqat `debtor_notes` (joriy holat, har o'quvchiga bitta), `debtor_contacts` (tarix, faqat qo'shiladi: tahrirlamang/o'chirmang) va `message_logs`. Yangi yo'l ham shunday bo'lsin.
- **Bog'lanishni yozish** faqat `logContact` orqali (tranzaksiya: tarix qatori + joriy holat). `PATCH /api/finance/debtors` (eski mijoz) ham shu yo'ldan o'tadi. `parseContactInput` (sof) tekshiradi; qo'lda "REMINDER" kanalini yozib bo'lmaydi.
- **Eslatma:** `queueDebtReminders` (`messages.ts`) navbatga qo'yadi, yetkazishni route `after(() => deliverLogs(...))` bilan bajaradi; keyin `recordReminderContacts`. Takror himoyasi ikki qatlam: cooldown (`MessageLog` event `DEBT`) va `dedupeKey` (`reminderRef(ymd, studentId)`). Avtomatik `DEBT` qoidasi bilan cooldown umumiy. Boshqa kanal/auditoriya qo'shsangiz shu ikki himoyani saqlang.
- **Holat avtomatik o'zgarmaydi:** to'lov kelganda faqat "qisman to'langan" belgisi hisoblanadi (`paidSinceContact`). Avtomatik o'tkazish qo'shilsa, tarixga yozing.
- **`agingBucket`** javobda oraliq KALITI (`D1_7` …), obyekt emas; `AGING_BUCKETS` dan yorliq oling.
- **Mobil jadval:** `sr-only` ustun sarlavhasi aylantirish konteyneri ichida bo'lishi uchun konteynerga `relative` kerak.
- **`prisma db push` cheklovi** (avvalgidek): mavjud jadvalga unique qo'shmang; `debtor_contacts` yangi jadval. Rollback: Vercel'ning oldingi deploy'iga qayting.

Tekshiruv: `npm test` (497), `npx tsc --noEmit`, `npx eslint .`, izolyatsiyalangan bazada `next build`, `scripts/integration/phase6-debtors.mjs` (97), `phase5-billing.mjs` (81), `phase4-groups.mjs` (126), `phase3-students.mjs` (408), `phase2-payments.mjs` (156), `phase1-pricing-report.mjs` (91). Brauzer tekshiruvi vaqtinchalik Playwright skripti edi (ssenariylari `EXXO_TEST_RESULTS.md` da).

Qoldirilgan (Phase 6): qarz yoshi bo'yicha alohida hisobot sahifasi/Excel (Phase 10 hisobotlar markazi bilan birga), muvaffaqiyatsiz eslatmani shu kuni qayta yuborish, qarzdor topshiriqlari (Phase 12), real SMS/Telegram provayderi bilan sinov (foydalanuvchi muhitida).

### Phase 7 — keyingi agent uchun eslatmalar

Saqlanishi shart bo'lgan qoidalar:
- **`Lead.status` bosqich turining nusxasi.** Bosqichni o'zgartirish faqat `moveStage` (lead-service.ts) orqali; KPI, dashboard, xabarlar auditoriyasi, AI va Excel eksport `status`/`source` enum'iga tayanadi. Maxsus manba `source=OTHER` + `sourceId` bilan saqlanadi.
- **Standart sozlamalar sekin yaratiladi:** `ensureLeadConfig(centerId)` (idempotent) GET/PATCH/stats/convert oldidan chaqiriladi va `stageId/sourceId` bo'sh eski va Excel lidlarini bog'laydi. Yangi lid yaratuvchi kod `createLeadCore` ni ishlatsin (takrorsiz, advisory lock; `$executeRaw`, `$queryRaw` emas — `void` ustun yiqiladi).
- **Rad etish:** `stageId` bilan LOST bosqichga o'tishda sabab (`lostReasonId` yoki `lostNote`) majburiy; eski `status:'LOST'` mijozi uchun majburiy emas. Qayta ochilganda sabab tozalanadi (tarixda qoladi).
- **O'chirish yo'q:** `DELETE /api/leads` arxivlaydi; `?hard=1` faqat arxivdagi lid uchun. Tarix (`lead_activities`) faqat qo'shiladi.
- **Ommaviy yo'llar** (`/f/*`, `/api/public/*`) autentifikatsiyasiz: ular faqat forma sozlamasi qaytaradi, markaz identifikatori va boshqa lidlar sizmasligi shart; takror yuborilganda javob bir xil bo'lsin. Tenant API'da faqat kalitdan olinadi.
- **API kalitlari** faqat xesh sifatida (`sha256`) saqlanadi; ochiq kalitni loglamang. Tezlik chegarasi `checkRateLimit` (bazada).
- **Konversiya:** parol javobda bir marta (`Cache-Control: no-store`); o'quvchi yaratish mantig'i `src/app/api/users/route.ts` POST ga o'xshash — u o'zgarsa `convertToStudent` ni ham tekshiring.
- **Sinov darsi** minimal (`trialAt`, `trialGroupId`): Phase 8 shuni kengaytirsin (ikkinchi tizim yaratmang).
- **`cacheComponents`:** `params` ishlatadigan sahifa `Suspense` ichida bo'lishi kerak (`/f/[slug]`).
- **Kanban:** `take: 1000`; ko'proq lid bo'lsa sahifalash kerak. Brauzer testida HTML5 drag-drop ba'zan tasodifiy o'tmaydi (Playwright).

Tekshiruv: `npm test` (511), `npx tsc --noEmit`, `npx eslint .`, izolyatsiyalangan bazada `next build`, `scripts/integration/phase7-leads.mjs` (107), phase1–6 skriptlari.

Qoldirilgan (Phase 7): sinov darsi natijasi (Phase 8), eslatma vaqti kelganda avtomatik xabar (Phase 18), ijtimoiy tarmoq botidan lid yaratish, Excel importida UTM/teg, 1000 tadan ortiq lid uchun sahifalash.

### Vercel Preview build yiqilishi (2026-12-19)

Shox `claude/confident-wozniak-0zb2pb` dagi barcha commit'larning Vercel Preview build'i yiqilgan (kodni o'zgartirmagan Phase 0 hujjat commit'i `5eab290` ham), `main` (`1828eff`) esa o'tgan: demak sabab kodda emas, Preview muhitida. Vercel loglariga kirib bo'lmadi, shuning uchun sabab TAXMIN: Preview muhitida `DATABASE_URL` yo'q, `prisma db push` esa "Environment variable not found: DATABASE_URL" bilan to'xtaydi (`.env`siz mahalliy takrorlandi). Tuzatish: `build` endi `scripts/vercel-build.mjs` (production/mahalliy xatti-harakat o'zgarmagan; faqat `VERCEL_ENV=preview` va `DATABASE_URL` yo'q bo'lsa `db push` o'tkazib yuboriladi). Agar Preview baribir yiqilsa, Vercel'dagi build logini ko'ring. Preview to'liq ishlashi uchun Vercel → Environment Variables da Preview uchun alohida DATABASE_URL va JWT_SECRET kiriting (production bazasini Preview'ga bermang: har Preview build `db push` qiladi).

