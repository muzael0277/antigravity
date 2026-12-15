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
- Ochiq nuqtalar: Vercel'da cron jadvali (`vercel.json`) qo'shilmagan; Hobby rejasida cron
  kuniga bir marta. Minutlik rejalashtirish uchun Pro reja yoki tashqi cron kerak.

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
  Gemini `AQ.` fallback, DeepSeek so'rov shakli). DeepSeek modeli `deepseek-flash` hali haqiqiy
  chaqiruv bilan tasdiqlanmagan: birinchi haqiqiy kalit bilan bitta so'rov yuborib tekshirish kerak.

## Environment variables (Vercel)
- `CRON_SECRET`: rejalashtirilgan postlar uchun cron himoyasi (AI chat).
- `APP_URL`: ochiq manzil (rasm URL'lari uchun, Telegram/Meta shu yerdan oladi).

| Variable | Needed for |
|---|---|
| `DATABASE_URL` | Everything. It must also be set for Preview, otherwise preview builds fail with P1012. |
| `JWT_SECRET` | Session tokens. |
| `ENCRYPTION_KEY` | Encrypting bot tokens. Do not change it later: saved tokens become unreadable and admins must reconnect their bots. |
| `APP_URL` | The public https URL, used for OAuth redirects and webhooks. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` | The platform bot, only for "sign in with Telegram". Center bots work without it. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in. Redirect URI: `<APP_URL>/api/auth/google/callback`. |
| `GEMINI_API_KEY` (or `LXCRM_GEMINI_KEY`) | Gemini, the first provider. Optional: `GEMINI_MODEL` (default `gemini-2.5-flash`), `IMAGE_MODEL` (default `gemini-2.5-flash-image`). |
| `DEEPSEEK_API_KEY` | DeepSeek, the second provider. Optional: `DEEPSEEK_MODEL` (default `deepseek-flash`), `DEEPSEEK_API_BASE`. |
| `OPENAI_API_KEY` | OpenAI, the third provider. Optional: `OPENAI_MODEL` (default `gpt-4.1-mini`), `OPENAI_API_BASE`. |
| `ANTHROPIC_API_KEY` | Claude, first for complex requests. Optional: `ANTHROPIC_MODEL` (default `claude-haiku-5-5`), `ANTHROPIC_API_BASE`. |

## State and known open points

- `main` = `27766b2`. The production deploy of it succeeded.
- The Telegram flows were tested against a mock Telegram server only, not real Telegram yet.
- Users who linked Telegram through the platform bot must press Start once in their center's
  new bot, or messages will not reach them.
- Ideas not done yet:
  - automated tests;
  - rate limiting on the auth endpoints;
  - a test for the Google flow with real credentials.
