# EXXO CRM — yangilash rejasi

Audit: [`EXXO_UPGRADE_AUDIT.md`](./EXXO_UPGRADE_AUDIT.md). Moliya qoidalari: [`EXXO_FINANCE_RULES.md`](./EXXO_FINANCE_RULES.md).
Test natijalari: [`EXXO_TEST_RESULTS.md`](./EXXO_TEST_RESULTS.md). O'zgarishlar jurnali: [`EXXO_CHANGELOG.md`](./EXXO_CHANGELOG.md).

## Ish qoidalari (o'zgarmas)

1. Faqat ishchi shoxda ishlanadi (`claude/confident-wozniak-0zb2pb`). `main`ga birlashtirish va production'ga chiqarish **faqat foydalanuvchining aniq ruxsati bilan**.
2. Har bosqich = alohida commit; commit'dan oldin: `npm test`, `npx tsc --noEmit`, `npx eslint`. Sxema o'zgarsa: izolyatsiyalangan bazada `prisma db push` (hech qachon `--accept-data-loss`).
3. Sxema o'zgarishlari faqat qo'shimcha: yangi jadval, yangi nullable/default ustun, yangi enum qiymati. Mavjud ustun o'chirilmaydi, turi o'zgartirilmaydi, unikal cheklov mavjud jadvalga qo'shilmaydi (`db push` `--accept-data-loss` talab qiladi).
4. Vercel har bir build'da (Preview ham) `prisma db push` qiladi: sxema o'zgargan har bir push build'da ishlaydi. Shuning uchun qo'shimcha-faqat qoidasi qat'iy.
5. Tenant: `centerId` doim sessiyadan; tashqi ID'lar `tenant.ts` orqali tekshiriladi; yangi route'lar `can()` bilan himoyalanadi.
6. Pul: butun so'm (`Int`); sanalar `Asia/Tashkent` (`tashkentYmd`); mavjud tarixiy yozuvlar jimgina o'zgartirilmaydi.
7. Sirlar (kalit, token) kodga yozilmaydi, loglarga chiqarilmaydi, `.env` commit qilinmaydi.
8. Ish tugaganini faqat amalga oshirilgan va tekshirilgan bo'lsa yoziladi. Tekshirib bo'lmaganlar "REQUIRES VERIFICATION" bo'lib qoladi.
9. Kontekst tugab qolsa: `docs/AI_HANDOFF.md` dagi "EXXO yangilash" bo'limida holat saqlanadi va oxirgi tugallangan bosqichdan davom etiladi.

## Bosqichlar tartibi va ustuvorlik

Ustuvorlik: avval pul to'g'riligi (xatolar F-01…F-07), keyin kassada kundalik ishlatiladigan imkoniyatlar, keyin qolganlari.

| Bosqich | Mazmun | Holat |
| --- | --- | --- |
| 0 | Audit, hujjatlar, bazaviy tekshiruv | bajarildi |
| 1 | Narx manbasi, ogohlantirish, ming ajratgich, narx tarixi, kassa va hisoblangan foyda hisoboti, reconciliation | bajarildi (pul maydoni kurs, guruh, shaxsiy narx va Phase 2 da to'lov oynasida; xarajat va oylik formalari keyingilarda) |
| 2 | To'lov oynasi, usullar/maqsadlar, bo'lib to'lash, qaytarish tarixi va cheki, void (o'chirish o'rniga) | bajarildi (qoldirilgan: `paidAt` ni qo'lda tanlash, o'quvchi rasmi, chek oldindan ko'rish, to'lovni boshqa o'quvchiga ko'chirish) |
| 3 | O'quvchilar bo'limi: ro'yxat, 15 bo'limli profil, ota-onalar, izoh, hujjat/shartnoma, kirish kartasi, holat, a'zolikni davom ettirish | bajarildi (qoldirilgan: shablon sozlamalari Phase 16, arxiv markazi Phase 17, ommaviy amallar) |
| 4 | Guruhlar va aqlli jadval: kun bo'yicha vaqt, yakshanba, sig'im, kutish ro'yxati, yordamchi o'qituvchi, nusxalash, bitirish, to'qnashuvlar, istisnolar, bayramlar, kalendar, guruh profili | bajarildi (qoldirilgan: istisnolarni davomat/bot/portal bilan bog'lash, sudrab ko'chirish) |
| 5 | Kengaytirilgan hisoblash: davrlar (30 kun / necha oy / chorak / yil / maxsus), birinchi davr, bayram va uzrli qoidalari, oldindan ko'rish, fon ishlari monitoringi | bajarildi (qoldirilgan: imtiyozli kunni qarzdorlikka ulash — Phase 6, avtomatik hisoblash hali `BILLING_AUTO_CHARGE=1` ortida) |
| 6 | Qarzdorlar CRM: aloqa holatlari va tarix, mas'ul, va'da, qarz yoshi, eski qarz tafsiloti, ommaviy eslatma (takrorsiz) | bajarildi (qoldirilgan: qarz yoshi bo'yicha alohida hisobot sahifasi/Excel, avtomatik holat o'zgarishi, qarzdor topshiriqlari Phase 12 da) |
| 7 | Savdo CRM: sozlanadigan bosqichlar/manbalar/sabablar, kanban, lid kartasi va tarix, takror aniqlash, arxiv, o'quvchiga aylantirish, UTM hisoboti, ommaviy forma, qabul API | bajarildi (qoldirilgan: sinov darsi natijasi/davomati Phase 8; eslatmalar bo'yicha avtomatik xabar Phase 18; ijtimoiy tarmoq botidan lid yaratish) |
| 8 | Sinov darslari | rejalashtirilgan |
| 9–10 | Tahlil dashboardi, hisobotlar markazi | rejalashtirilgan |
| 11–12 | Imtihonlar, xodim vazifalari | rejalashtirilgan |
| 13–16 | Mini App, o'yinlashtirish, kutubxona, hujjatlar | rejalashtirilgan |
| 17–19 | Arxiv va sozlamalar, aloqa avtomatlashtirish, UI/UX | rejalashtirilgan |
| 20 | Yakuniy test va yetkazib berish | har bosqich bilan birga |

Holat ustuni har bosqich tugaganda yangilanadi. Bosqichni to'liq tugatmasdan keyingisiga o'tilmaydi; bajarilmagan qismlar aniq yoziladi.

## Bosqich 1 — bajarilgan ishlar

Tafsilot: [`EXXO_CHANGELOG.md`](./EXXO_CHANGELOG.md), qoidalar: [`EXXO_FINANCE_RULES.md`](./EXXO_FINANCE_RULES.md) §3a, §6, §7, natijalar: [`EXXO_TEST_RESULTS.md`](./EXXO_TEST_RESULTS.md).

- **Sof modullar** (`node --test` da ishlaydi): `pricing-rules.ts` (manba yorlig'i, `checkPrice`, kurs/guruh/shaxsiy narx tekshiruvi, tarix farqi), `money-input.ts` (ming ajratgich, kursor), `finance-report.ts` (kassa, hisoblangan foyda, ko'prik, tekshiruv holati).
- **Server:** shubhali narxda `409 needsConfirm` (`price-guard.ts`), tarix yozuvi (`price-history.ts`, `PriceChange`), `GET /api/price-history`, `GET /api/finance/report`.
- **Interfeys:** `MoneyInput`, `FormModal` (`money`, `moneyIf`, `help`, `warn` maydonlari), `PriceConfirmDialog` (guruh, kurs, shaxsiy narx uchun bitta), `PriceHistoryModal`, `FinanceReport` (Moliya → "Hisobot"), narx manbasi nishonlari, `Modal` portali.
- **Qoldirildi:** to'lov/xarajat/oylik formalaridagi pul maydoni (Phase 2+), "LXCRM" matnlarini almashtirish (Phase 19), balanslar o'zaro tekshiruvi, parallel hisoblash testi.

## Bosqich 2 — bajarilgan ishlar

Tafsilot: [`EXXO_CHANGELOG.md`](./EXXO_CHANGELOG.md), qoidalar: [`EXXO_FINANCE_RULES.md`](./EXXO_FINANCE_RULES.md) §5a, §6, natijalar: [`EXXO_TEST_RESULTS.md`](./EXXO_TEST_RESULTS.md).

- **Sof modullar:** `payment-methods.ts` (usul va maqsad katalogi, yorliqlar), `payment-rules.ts` (qatorlarni tekshirish, chegirmani taqsimlash, qaytarish va bekor qilish qoidalari, kalit formati, takror oynasi). Testlar: `payment-methods.test.ts`, `payment-rules.test.ts`, `payment-guard.test.ts`.
- **Server:** `payment-service.ts` (`createPayment`, `refundPayment`, `voidPayment`, `searchPaymentStudents`; tranzaksiyalar, idempotentlik, atomik qaytarish), `receipts.ts` (qulf bilan chek raqami, qaytarish cheki), `GET /api/finance/students`, `POST /api/finance` (`payment` yangi `lines[]`, `voidPayment`), `POST /api/students/{id}/billing` (`refundPayment`).
- **Interfeys:** `PaymentModal` (Moliya va o'quvchi profili uchun bitta), `PaymentActionModals` (qaytarish, bekor qilish), yangilangan `FinanceManager`, `StudentProfile`, `ReceiptsPanel`, `FinanceReport`, dashboard.
- **Hisobot:** "Boshqa kirimlar", qaytarish kassada qaytarilgan sanada, maxsus usul nomi bo'yicha qator.
- **Sxema (faqat qo'shimcha):** enum `UZUM`, `OTHER`, `PaymentPurpose`; `payments` yangi ustunlar; jadvallar `payment_refunds`, `payment_request_keys`; `receipts.refund_id`.
- **Tekshiruv:** `scripts/integration/phase2-payments.mjs` (156 HTTP tekshiruv, parallellik, tenant, ruxsat, Excel); Phase 1 regressiyasi (91) o'tadi.
- **Qoldirildi:** `paidAt` ni qo'lda tanlash, o'quvchi rasmi, chek oldindan ko'rish va chekda keyingi balans, to'lovni boshqa o'quvchiga ko'chirish, xarajat/oylik formalaridagi pul maydoni (Phase 19), haqiqiy Xprinter'da chop etish (REQUIRES VERIFICATION).

## Bosqich 3 — bajarilgan ishlar

Tafsilot: [`EXXO_CHANGELOG.md`](./EXXO_CHANGELOG.md), qoidalar: [`EXXO_FINANCE_RULES.md`](./EXXO_FINANCE_RULES.md) §5b, natijalar: [`EXXO_TEST_RESULTS.md`](./EXXO_TEST_RESULTS.md).

- **Sof modullar:** `student-profile.ts` (holat o'tishlari, profil/ota-ona/izoh tekshiruvi), `custom-fields.ts`, `student-filters.ts`, `student-tabs.ts` (15 bo'lim, huquq jadvali, davomat/baho hisoblari), `student-documents.ts`, `student-photo.ts`, `contract-template.ts`, `login-card.ts`, `student-print.ts`.
- **Server:** `student-service.ts`, `student-tabs-service.ts`, `student-http.ts`; `GET /api/students`, `/api/students/[id]` (GET/PATCH), `status`, `transfer-branch`, `guardians`, `notes`, `photo`, `documents`, `login-card`, `tabs/[tab]`, `group-options`, `/api/custom-fields`; `billing` ga `resumeFreeze`.
- **Interfeys:** `src/components/student/*` (ro'yxat, yaratish oynasi, profil qobig'i, 15 bo'lim, dialoglar), `StudentProfile` (moliya) profil ichiga joylanadi; menyuga "O'quvchilar"; `/dashboard/users/[id]` yangi profilga yo'naltiradi.
- **Sxema (faqat qo'shimcha):** enum `StudentStatus`; `users` ga 13 ta ixtiyoriy/standart ustun; jadvallar `student_guardians`, `student_notes`, `custom_field_defs`, `student_documents`.
- **Tekshiruv:** `scripts/integration/phase3-students.mjs` (408 HTTP tekshiruv), Phase 1 (91) va Phase 2 (156) regressiyasi, 433 birlik testi, brauzer tekshiruvi.

## Bosqich 4 — bajarilgan ishlar

Tafsilot: [`EXXO_CHANGELOG.md`](./EXXO_CHANGELOG.md), natijalar: [`EXXO_TEST_RESULTS.md`](./EXXO_TEST_RESULTS.md).

- **Sof modul:** `group-schedule.ts` (hafta jadvali, ko'rinishlar oralig'i, `expandGroup`, to'qnashuvlar, istisno/bayram tekshiruvi) + 26 test.
- **Server:** `group-schedule-service.ts` (qoidalar, kalendar, `enrollGuard`), `group-profile-service.ts` (10 bo'lim); `GET/POST /api/groups`, `PATCH /api/groups/[id]` kengaytirildi; `waitlist`, `exceptions`, `graduate`, `duplicate`, `profile`; `/api/holidays`, `/api/schedule`.
- **Interfeys:** `src/components/groups/*` (jadval muharriri, jadval/sig'im oynasi, kutish ro'yxati, bayramlar, dars oynasi, kalendar, guruh profili); `GroupsManager` yangilandi; sahifalar `/dashboard/schedule`, `/dashboard/groups/[id]`.
- **Sxema (faqat qo'shimcha):** enum `GroupAcademicStatus`; `groups` ga 7 ta ustun; jadvallar `group_waitlist`, `holidays`, `lesson_exceptions`.
- **Tekshiruv:** `scripts/integration/phase4-groups.mjs` (126), Phase 1–3 regressiyasi (91 + 156 + 408), 459 birlik testi, brauzer tekshiruvi.

## Bosqich 5 — bajarilgan ishlar

Tafsilot: [`EXXO_CHANGELOG.md`](./EXXO_CHANGELOG.md), qoidalar: [`EXXO_FINANCE_RULES.md`](./EXXO_FINANCE_RULES.md) §5d, natijalar: [`EXXO_TEST_RESULTS.md`](./EXXO_TEST_RESULTS.md).

- **Sof modul:** `billing-cycles.ts` (davr oynalari, summa, siyosat, uzrli/bayram qoidalari) + 22 test; `billing.ts` bayram va `PERIOD` turini qo'llaydi.
- **Server:** `billing-service.ts` (`ensureCycles`, `previewDueCharges`, tranzaksiyali hisob yaratish, xatolarni sanash), `job-runs.ts` (`runJob`); `GET /api/finance/charges/preview`, `GET /api/jobs`, `POST /api/jobs/[id]/retry`; `/api/settings/billing` siyosat bilan kengaytirildi; kurs/guruh/davomat API'lari yangi maydonlarni qabul qiladi.
- **Interfeys:** kurs/guruh formalarida davr maydonlari, Sozlamalarda "Hisoblash qoidalari", `RunChargesButton` oldindan ko'rish dialogi, davomatda "Uzrli sabab bilan", `/dashboard/jobs` ("Fon ishlari") sahifasi va menyu bandi.
- **Sxema (faqat qo'shimcha):** `courses`/`groups` ga `billing_cycle`, `cycle_length`, `billing_day`; `centers.billing_policy`; `attendances.excused`; jadval `job_runs`.
- **Tekshiruv:** `scripts/integration/phase5-billing.mjs` (81), Phase 1–4 regressiyasi (91 + 156 + 408 + 126), 481 birlik testi, 25 brauzer tekshiruvi.

## Bosqich 6 — bajarilgan ishlar

Tafsilot: [`EXXO_CHANGELOG.md`](./EXXO_CHANGELOG.md), qoidalar: [`EXXO_FINANCE_RULES.md`](./EXXO_FINANCE_RULES.md) §5e, natijalar: [`EXXO_TEST_RESULTS.md`](./EXXO_TEST_RESULTS.md).

- **Sof modul:** `debt-aging.ts` (qoldiqni eng eski hisobdan yopish, qarz yoshi va oraliqlar, kiritishni tekshirish, takror kaliti) + 16 test; `billing.ts` aloqa holatlari kengaytirildi (eskilari saqlangan).
- **Server:** `debt-collection-service.ts` (`listDebtorsCrm`, `getDebtorDetail`, `logContact`, `recordReminderContacts`), `messages.ts` da `queueDebtReminders`; `GET/PATCH /api/finance/debtors` (kengaytirilgan, eski maydonlar saqlangan), `GET/POST /api/finance/debtors/[studentId]`, `POST /api/finance/debtors/remind`.
- **Interfeys:** Qarzdorlar sahifasi (qarz yoshi kartochkalari, filtrlar, holat/mas'ul/oxirgi-keyingi bog'lanish/va'da ustunlari, tanlab eslatma), qarzdor kartochkasi (bog'lanish, qarz tafsiloti, to'lovlar, tarix), eslatma oynasi.
- **Sxema (faqat qo'shimcha):** `debtor_notes` ga 5 ustun; yangi jadval `debtor_contacts`.
- **Tekshiruv:** `scripts/integration/phase6-debtors.mjs` (97), Phase 1–5 regressiyasi (91 + 156 + 408 + 126 + 81), 497 birlik testi, 25 brauzer tekshiruvi.

## Bosqich 7 — bajarilgan ishlar

Tafsilot: [`EXXO_CHANGELOG.md`](./EXXO_CHANGELOG.md), API: [`LEAD_API.md`](./LEAD_API.md), natijalar: [`EXXO_TEST_RESULTS.md`](./EXXO_TEST_RESULTS.md).

- **Sof modul:** `lead-core.ts` (bosqich/manba/sabab kiritishi, teglar, eslatma, UTM, forma sozlamasi, yuborishni tekshirish, API kalit yaratish/xeshlash) + 14 test.
- **Server:** `lead-service.ts` (`ensureLeadConfig` — markaz uchun standart bosqich/manba/sabab va eski lidlarni bog'lash; `createLeadCore` — takrorsiz yaratish; `moveStage`; `convertToStudent`); `GET/POST/PATCH/DELETE /api/leads` (eski mijoz moslik), `/api/leads/[id]`, `/activities`, `/convert`, `/stats`, `/settings/[kind]`, `/forms`, `/keys`, ommaviy `/api/public/lead-forms/[slug]` va `/api/public/leads`.
- **Interfeys:** kanban (sudrab-tashlash), lid kartasi + tarix, sozlamalar (bosqich, manba, sabab, forma, kalit), marketing hisoboti, `/f/[slug]` ommaviy forma.
- **Sxema (faqat qo'shimcha):** `leads` ga ixtiyoriy ustunlar; yangi jadvallar `lead_stages`, `lead_sources`, `lead_lost_reasons`, `lead_activities`, `lead_api_keys`, `lead_forms`.
- **Tekshiruv:** `scripts/integration/phase7-leads.mjs` (107), Phase 1–6 regressiyasi, 511 birlik testi, brauzer tekshiruvi (12).

## Qaytarish (rollback)

- Kod: shox commit'larini `git revert` (har bosqich alohida commit bo'lgani uchun alohida qaytariladi).
- Sxema: faqat qo'shimcha o'zgarishlar bo'lgani uchun eski kod yangi ustun/jadvallarga e'tibor bermaydi; ma'lumot yo'qolmaydi. **Istisno (Phase 2):** bazada `UZUM`/`OTHER` usulli to'lov yoki qaytarish bo'lsa, eski Prisma mijozi uni o'qiy olmaydi: avval `EXXO_FINANCE_RULES.md` §5a dagi SQL bilan ularni `TRANSFER` ga o'tkazing.
- Tez qaytarish: Vercel'da oldingi muvaffaqiyatli deploy'ga qaytish (qayta build qilinmaydi). Eski commit'ni qayta build qilish `prisma db push` orqali yangi ustun/jadvallarni tashlashga urinadi va ma'lumot bo'lsa rad etadi (build to'xtaydi, ma'lumot saqlanadi): avval sxemani qo'lda qaytaring yoki oldingi deploy'ni tiklang.
- **Phase 3:** sxema faqat qo'shimcha (yangi enum, ustun va jadvallar), eski kod ularga e'tibor bermaydi. Eski commit'ni qayta build qilish `prisma db push` orqali ularni tashlashga urinadi va ma'lumot bo'lsa rad etadi: tez qaytarish uchun Vercel'ning oldingi deploy'iga qaytish ishlatiladi. Qiymatli ma'lumot (ota-ona kontaktlari, izohlar, hujjatlar, shartnomalar) yangi jadvallarda qoladi.
- Production'ga chiqarish alohida qaror: avval Preview + izolyatsiyalangan baza, so'ng foydalanuvchi tasdig'i.
- **Phase 4:** sxema faqat qo'shimcha (yangi enum, 7 ustun, 3 jadval). Eski commit'ni qayta build qilmang (`db push` ularni tashlashga urinadi): tez qaytarish uchun Vercel'ning oldingi deploy'iga qayting. Kutish ro'yxati, bayramlar va dars istisnolari yangi jadvallarda saqlanib qoladi.
- **Phase 6:** sxema faqat qo'shimcha (`debtor_notes` ga 5 ustun, yangi jadval `debtor_contacts`); eski kod ularga e'tibor bermaydi, bog'lanish tarixi saqlanib qoladi. Eski commit'ni qayta build qilmang (`db push` ularni tashlashga urinadi): Vercel'ning oldingi deploy'iga qayting. Eski kod yangi holatlarni (masalan "Qisman to'langan") ko'rsata olmaydi, lekin ma'lumot yo'qolmaydi.
- **Phase 5:** sxema faqat qo'shimcha (6 ustun, 1 jadval). **Muhim:** eski kod `PERIOD` hisoblarini va davr sozlamasini bilmaydi: agar kodni qaytarsangiz, avval davrli (chorak/yil/…) kurs va guruhlarni "Kalendar oy"ga qaytaring, aks holda eski kod ularning davr narxini har oy yozadi. Tez qaytarish uchun Vercel'ning oldingi deploy'iga qayting; eski commit'ni qayta build qilmang (`db push` yangi ustun/jadvalni tashlashga urinadi). Yozilgan `PERIOD` hisoblar va `job_runs` tarixi saqlanib qoladi.
- **Phase 7:** sxema faqat qo'shimcha (`leads` ga ustunlar, 6 yangi jadval); eski kod ularga e'tibor bermaydi. Eski commit'ni qayta build qilmang (`db push` tashlashga urinadi): Vercel'ning oldingi deploy'iga qayting. Eslatma: eski kod lidni qattiq o'chiradi (arxiv yo'q) va bosqichlarni bilmaydi; `Lead.status` doim sinxron saqlanadi, shuning uchun eski kod to'g'ri ishlaydi.
