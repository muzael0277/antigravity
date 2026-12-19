# EXXO CRM — test natijalari

Har bosqichdan keyin yangilanadi. Barcha migratsiya/build tekshiruvlari **izolyatsiyalangan mahalliy bazada** (`exxo_upgrade`) bajariladi; production bazasiga hech qachon ulanilmaydi.

## Bazaviy holat (Phase 0, `main` @ `d8a9705`)

| Tekshiruv | Buyruq | Natija |
| --- | --- | --- |
| Birlik testlari | `npm test` | 214 / 214 o'tdi, 0 xato |
| Tur tekshiruvi | `npx tsc --noEmit` | xatosiz (avval `npx prisma generate`) |
| Lint | `npx eslint` | xatosiz |
| Build | `DATABASE_URL=<izolyatsiyalangan> npx next build` | muvaffaqiyatli |
| Sxema | `DATABASE_URL=<izolyatsiyalangan> npx prisma db push --skip-generate` | bo'sh bazaga sinxron |

Eslatma: `prisma generate` qilinmagan eski mijoz bilan `tsc` 17 ta soxta xato beradi (yangi modellar/maydonlar yo'q). Yangi checkout'dan keyin doim `npx prisma generate`.

Mavjud testlar faqat sof mantiqni qamraydi (billing, ish haqi, SMS, chek, imtihon, rollar, rate-limit va h.k.). DB bilan integratsiya, tenant ajratish va parallellik testlari yo'q; ular bosqichlar bilan qo'shiladi.

## Bosqichlar bo'yicha natijalar

(har bosqich tugagach shu yerga qo'shiladi; yangisi pastga)

### Phase 1 — narx manbasi, narx xavfsizligi, kassa va hisoblangan foyda hisoboti

Hammasi izolyatsiyalangan mahalliy bazada (`exxo_upgrade`); production'ga ulanilmagan.

| Tekshiruv | Buyruq | Natija |
| --- | --- | --- |
| Birlik testlari | `npm test` | **295 / 295** o'tdi (bazaviy 214 + 81 yangi: `money-input` 8, `pricing-rules` 57, `finance-report` 16) |
| Tur tekshiruvi | `npx tsc --noEmit` | xatosiz |
| Lint | `npx eslint src scripts/integration` | xatosiz |
| Build | `DATABASE_URL=<izolyatsiyalangan> npx next build` | muvaffaqiyatli, ogohlantirishsiz; yangi route'lar: `/api/price-history`, `/api/finance/report` |
| Sxema | `DATABASE_URL=<izolyatsiyalangan> npx prisma db push` | yangi jadval `price_changes` qo'shildi, mavjud jadvallar o'zgarmadi |
| HTTP integratsiya | `scripts/integration/phase1-pricing-report.mjs` | **91 / 91** o'tdi |
| Brauzer tekshiruvi (Chromium) | vaqtinchalik Playwright skripti (repoga kirmaydi) | **38 / 38** o'tdi |

**HTTP integratsiya** (`npm test` ga kirmaydi, chunki ishlayotgan ilova va baza kerak). Skript baza nomi `exxo_upgrade`, `*_test` yoki `*_itest` bo'lmasa rad etadi va ulanish satrini chop etmaydi. Ikkita markaz yaratadi, imzolangan sessiya cookie'si bilan so'rov yuboradi, oxirida o'zi yaratganini o'chiradi (tekshirildi: qoldiq 0).

```bash
DATABASE_URL=<test baza> JWT_SECRET=<kamida 16 belgi> npx next build
DATABASE_URL=<test baza> JWT_SECRET=<shu> npx next start -p 3999
DATABASE_URL=<test baza> JWT_SECRET=<shu> NO_PROXY=127.0.0.1 node scripts/integration/phase1-pricing-report.mjs
```

Qamrov (91 tekshiruv):
- guruh narxi: 260 → 409, tasdiqsiz bazaga yozilmaydi, tasdiq bilan 201, tarix qatorlari (kim, sabab, sana), 260 → 260 000 to'g'rilash tasdiqsiz o'tadi, 0 va 10 barobar → 409, meros narxga qaytish;
- kurs narxi: xuddi shunday, tur almashganda tarixga faqat tegishli maydonlar, narx o'zgarmasa tarix va tasdiq yo'q;
- o'quvchining shaxsiy narxi: 260, 0, 100%, 95%, summa chegirmasi 300 000 → 409; oddiy chegirmalar tasdiqsiz 201; tasdiq bayrog'i faqat mantiqiy `true`; taqqoslash bazasi guruhning o'z narxi (kurs emas); eski tekshiruvlar (foiz > 100, noto'g'ri tur, guruhda bo'lmagan o'quvchi) saqlangan;
- ruxsat va izolyatsiya: boshqa markaz admini guruh, kurs va shaxsiy narxni o'zgartira olmaydi (404), narx tarixi va hisobot boshqa markaz uchun bo'sh; o'qituvchi 403 va kirmagan 401 (narx tarixi, hisobot, shaxsiy narx); buxgalter hisobotni ko'radi (200);
- moliya hisoboti: aniq summalar (kassa kirimi 510 000, qaytarish 215 000, chiqim 1 100 000, sof −805 000; hisoblangan 260 000, qaytarish 60 000, chegirma 20 000, daromad 180 000, xarajat 900 000, foyda −720 000; eski qarz 150 000 daromadga kirmaydi; ko'prik 85 000 = −115 000 − (−200 000)), 8 tekshiruvning holati, eski `GET /api/finance` `summary` kalitlari saqlangani.

**Brauzer tekshiruvi** (38): guruh va kurs formalarida "260 000" ko'rinishi, kursor o'rtada yozilganda joyida qolishi (21 960 000) va Backspace, kursdan meros narx izohi, "260 so'm juda kam" ogohlantirishi, "Narxni tasdiqlang" / "Baribir saqlash" oqimi (guruh va shaxsiy narx), tasdiq oynasi forma ustida bosiladigan ekani, narx tarixi oynasi, moliya "Hisobot" yorlig'i, o'quvchi profilida "Kurs narxi", shaxsiy narx formasida foiz/so'm rejimlari va natija narx izohi, Escape, brauzer konsolida kutilmagan xato yo'qligi (faqat 2 ta maqsadli 409). Skript repoga qo'shilmadi: Playwright loyiha bog'liqligi emas.

**Testlar topgan xatolar (tuzatilgan):**
1. `checkPrice` 260 → 260 000 to'g'rilashni "1000 barobar oshdi" deb tasdiq so'rardi: asos 1000 dan kam bo'lsa solishtirilmaydi (3 ta regressiya testi).
2. `Modal` sahifa o'ramidagi `transform` tufayli ko'rinish oynasiga emas, o'ramga bog'lanib qolgan edi (F-17): portalga o'tkazildi, geometriya brauzerda tekshirildi.
3. Shaxsiy narxdagi 0 xabari xato yorlig'i bilan takrorlanardi ("Shaxsiy narx: Shaxsiy narx 0..."): matn tuzatildi, test qo'shildi.

**Cheklovlar (halol holat):**
- Production ma'lumoti yo'q: 260 vs 260 000 ning haqiqiy sababi (ehtimol `Group.price = 260`) isbotlanmagan; yangi hisobotdagi "Shubhali narxlar" ro'yxati production'da shuni ko'rsatadi. REQUIRES VERIFICATION.
- Brauzer tekshiruvi bitta ko'rinish o'lchamida (1360×900), mobil o'lcham tekshirilmagan.
- Parallel hisoblash (ikki so'rov bir vaqtda) uchun integratsiya testi yozilmagan; himoya DB UNIQUE (`Charge.uniqueKey`) ga tayanadi.
- Server logida `student-code.ts` dagi kutilgan unikal cheklov poygasi (`prisma:error`, kod ushlaydi va qayta urinadi) ko'rinishi mumkin; bu Phase 1 dan oldingi, zararsiz holat.

### Phase 2 — to'lovlar: qidiruv, bo'lib to'lash, qaytarish tarixi, bekor qilish

Hammasi izolyatsiyalangan mahalliy bazada (`exxo_upgrade`); production'ga ulanilmagan.

| Tekshiruv | Buyruq | Natija |
| --- | --- | --- |
| Birlik testlari | `npm test` | **340 / 340** o'tdi (Phase 1: 295 + 45 yangi: `payment-methods` 10, `payment-rules` 21, `payment-guard` 1, `finance-report` +9, `receipt-core` +4) |
| Tur tekshiruvi | `npx tsc --noEmit` | xatosiz (avval `npx prisma generate`) |
| Lint | `npx eslint src scripts/integration` | xatosiz |
| Build | `DATABASE_URL=<izolyatsiyalangan> npm run build` (`prisma generate && prisma db push && next build`) | muvaffaqiyatli; `db push` `--accept-data-loss`siz ishladi |
| HTTP integratsiya (Phase 2) | `scripts/integration/phase2-payments.mjs` | **156 / 156** o'tdi |
| HTTP integratsiya (Phase 1 regressiya) | `scripts/integration/phase1-pricing-report.mjs` | **91 / 91** o'tdi |
| Brauzer tekshiruvi (Chromium) | vaqtinchalik Playwright skripti (repoga kirmaydi) | **40 / 40** o'tdi |

**HTTP integratsiya** (`npm test` ga kirmaydi). Phase 1 dagi kabi baza nomi himoyasi (`exxo_upgrade`, `*_test`, `*_itest`), `JWT_SECRET` kamida 16 belgi, server 3999 portda; ikkita markaz yaratadi va oxirida o'zi o'chiradi (qoldiq 0 tekshirildi).

```bash
DATABASE_URL=<test baza> JWT_SECRET=<shu> NO_PROXY=127.0.0.1 node scripts/integration/phase2-payments.mjs
```

Qamrov (156 tekshiruv):
- **qidiruv** (`GET /api/finance/students`): ism, telefon, ID, bo'sh so'rov, faol emas o'quvchi tartibi, boshqa markaz o'quvchisi ko'rinmaydi, o'qituvchi 403, kirmagan 401;
- **to'lov yaratish:** oddiy, eski shakl (`lines`siz), `REGISTRATION` va kitob maqsadi balansga kirmaydi, bo'lib to'lash (chegirma birinchi o'qish qatoriga, bitta `batchId`, qator tartibi, bitta umumiy chek), buxgalter yarata oladi (o'qituvchi 403, kirmagan 401);
- **rad etiladigan so'rovlar** (hech biri bazaga yozmaydi): chegirma sababsiz, chegirma faqat kitob qatorida, 7 ta qator, summa 0 / manfiy / matn, "Boshqa" usul nomsiz, noma'lum usul (jimgina naqdga aylanmaydi) va maqsad, qatorlar massiv emas yoki bo'sh, o'quvchi ko'rsatilmagan; boshqa markaz o'quvchisi, o'qituvchi ID'si, boshqa markaz guruhi va o'quvchi a'zo bo'lmagan guruh;
- **takrordan himoya:** bir kalit bilan qayta yuborish = birinchi natija; **6 ta parallel bir xil kalitli so'rov = aniq 1 ta to'lov**; takroriy to'lov `409 duplicateWarning`, `confirmDuplicate` bilan o'sha kalitda o'tadi; kalit markaz bo'yicha alohida;
- **qaytarish:** tekshiruvlar (sababsiz, summa 0, ortiqcha 400, to'liq qaytarilgan 409), qisman va to'liq, o'sha kalit bilan takror = bitta yozuv, **bir to'lovdan 6 ta parallel qaytarish: umumiy summadan oshmaydi (aniq 3 tasi o'tadi), chek raqamlari takrorlanmaydi**, bitta kalit bilan 5 ta parallel = 1 yozuv, qaytarish cheklari, boshqa markaz 404, ruxsat 403/401, buxgalter qaytara oladi;
- **bekor qilish (void):** sabab majburiy, yagona va bo'lingan to'plam, qaytarilgan to'lov 409, ikkinchi marta bekor 409, `DELETE` 400, `PATCH` faqat izoh, boshqa markaz 404;
- **ro'yxatlar va cheklar:** `GET /api/finance` jami, `GET /api/receipts` turi/usullari/bekor/raqamlar/qidiruv, chek yaratish endpointlari, o'quvchi profilidagi qaytarish tarixi;
- **hisobot:** kassa kirimi, qaytarishlar (qaytarilgan sanada), "boshqa kirimlar", ko'prik tengligi, tekshiruvlar;
- **Excel eksport** (exceljs bilan o'qiladi): ustunlar tartibi, faqat bekor qilinmagan qatorlar, maxsus usul nomi.

**Brauzer tekshiruvi** (40, 1360×900 va mobil 375px): qidiruv (ism, ID, telefon, guruh, qarz ko'rinadi), Enter bilan tanlash formani yubormaydi, "60000" → "60 000", 3 qatorli bo'lib to'lash (naqd + Uzum + "Humo kartasi" kitob uchun) va xulosa summalari, chegirma sababsiz xato / sabab bilan saqlash, bazadagi yozuvlar (bitta batch), jadval nishonlari, takroriy to'lov oynasi va "Baribir saqlash", qaytarish ("To'liq" tugmasi, sababsiz va 2 belgili sabab rad, qisman 20 000, qaytarish cheki bazada), void ("sababsiz" rad, saqlandi, jadvalda "Bekor qilingan"), Cheklar yorlig'i ("Qaytarish cheki", "Naqd + Uzum + Humo kartasi"), o'quvchi profili (nishonlar, chek tugmalari, oldindan tanlangan o'quvchi, ro'yxatdan o'tish to'lovi balansni o'zgartirmaydi), hisobotdagi "Boshqa kirimlar" = 45 000 va "Humo kartasi", Esc, mobilda gorizontal siljish yo'q va oyna ekran ichida, brauzer konsolida kutilmagan xato yo'q (faqat takroriy to'lov uchun ataylab 1 ta 409).

**Testlar topgan xatolar (tuzatilgan):**
1. Poyga: bir xil kalitli parallel so'rovlardan biri birinchisini topmasdan "takroriy to'lov" ogohlantirishini olardi: `createPayment` ogohlantirishdan oldin kalit bo'yicha javobni qidiradi (6 parallel so'rov testi).
2. `prisma db push` mavjud jadvalga unique cheklov qo'shishni (hatto yangi nullable ustunda ham) `--accept-data-loss`siz rad etadi: `Receipt.refundId` noyob emas, yagonalik chek yaratishdagi qulf (advisory lock) bilan; so'rov kaliti alohida yangi jadvalda.

**Cheklovlar (halol holat):**
- Chop etish (Xprinter) tekshirilmagan: brauzer testida avto-chop o'chirilgan; haqiqiy printerda tekshirish kerak (REQUIRES VERIFICATION).
- Bildirishnomalar (Telegram/SMS) haqiqiy tokensiz sinalmagan; matn yo'li faqat birlik testlari bilan.
- Parallellik testi bitta Next jarayonida (6 parallel so'rov); himoya DB darajasida (advisory lock, UNIQUE indekslar, shartli `UPDATE`), shuning uchun jarayonlar soniga bog'liq emas, lekin bir nechta serverless nusxa bilan alohida sinalmagan.
- Production ma'lumotida mavjud to'lovlar `purpose = TUITION` standart qiymatini oladi (bo'sh bazada va eski shakldagi so'rov bilan tekshirildi); haqiqiy production nusxasida tekshirilmagan (REQUIRES VERIFICATION).
- Server logida `payment_request_keys` va `payment_refunds` dagi kutilgan unikal cheklov xabarlari (`prisma:error`, P2002) ko'rinadi: kod ularni ushlab, takror so'rov sifatida qayta ishlaydi.

### Phase 3 — o'quvchilar bo'limi

Hammasi izolyatsiyalangan mahalliy bazada (`exxo_upgrade`); production'ga ulanilmagan.

| Tekshiruv | Buyruq | Natija |
| --- | --- | --- |
| Birlik testlari | `npm test` | **433 / 433** o'tdi (Phase 2: 340 + 93 yangi: `student-profile`, `custom-fields`, `student-filters`, `student-tabs`, `student-documents`, `student-photo`, `contract-template`, `login-card`, `student-print`) |
| Tur tekshiruvi | `npx tsc --noEmit` | xatosiz |
| Lint | `npx eslint src` | xatosiz |
| Build | `DATABASE_URL=<izolyatsiyalangan> npx next build`, sxema `prisma db push` (`--accept-data-loss`siz) | muvaffaqiyatli; baza sinxron |
| HTTP integratsiya (Phase 3) | `scripts/integration/phase3-students.mjs` | **408 / 408** o'tdi |
| HTTP integratsiya (Phase 2 regressiya) | `scripts/integration/phase2-payments.mjs` | **156 / 156** o'tdi |
| HTTP integratsiya (Phase 1 regressiya) | `scripts/integration/phase1-pricing-report.mjs` | **91 / 91** o'tdi |
| Brauzer tekshiruvi (Chromium, vaqtinchalik skript, repoga kirmaydi) | `smoke` + `flow` | **33 / 33** o'tdi, brauzer xatolari yo'q |

**HTTP integratsiya qamrovi** (`npm test` ga kirmaydi; baza nomi himoyasi, ikkita markaz, oxirida tozalanadi): ro'yxat va filtr sonlari (to'qqiz filtr), qidiruv, tartib, sahifalash; profil GET/PATCH (faqat yuborilgan maydonlar); qo'shimcha maydonlar (majburiy, faolsiz, SELECT, son, sana); ota-ona kontaktlari (asosiy yagona); izohlar (muallif/moderator huquqi); surat (turini tekshirish, 2 MB); hujjat va shartnoma raqamlari (ketma-ket, parallel); kirish kartasi (yangi parol, sessiyalar bekor, jurnalda parol yo'q); tab ma'lumotlari (o'qituvchi faqat o'z guruhlari); holat o'tishlari, arxivlash (sabab, HAS_GROUPS, parallel so'rovlar), tiklash, hisob faolligi mustaqilligi; filialga ko'chirish (tasdiq, moliya o'zgarmaydi); faoliyat tarixi; `/api/users` kengaytmasi; xabar auditoriyasi; markazlararo izolyatsiya (har bir yo'l 401/404); rol huquqlari. **Phase 3 oxirida qo'shildi (24 ta):** arxivdagi o'quvchini guruhga qo'shish 409; `group-options` (a'zolik belgisi, huquq 403, markazlararo 404, 401); `resumeFreeze` (noto'g'ri sana 400, mavjud emas 404, huquqsiz 403, boshqa markaz 404, sanadan tugatish, qayta tugatish 409, boshlanish kunidan bekor qilish, balans idempotentligi, jurnal).

**Brauzer ssenariylari:** ro'yxat va filtrlar; yaratish oynasi; 15 bo'limning hammasi xatosiz ochiladi; amallar menyusi (9 band); kirish kartasi va shartnoma oynalari; eski `/dashboard/users/{id}` yangi profilga yo'naltiriladi; mobil (390 px) da gorizontal siljish yo'q; profilni tahrirlash (bazada tekshirildi); ota-ona qo'shish; guruhga qo'shish; izoh; arxivlash (guruhdan chiqarish bilan, hisob faol qoldi) va tiklash; yangi o'quvchi yaratish va bir martalik parol.

**Topilgan va tuzatilgan:** (1) tab endpointlarida o'qituvchi doirasi; (2) `isCalendarYmd` (mavjud bo'lmagan sana qabul qilinardi); (3) parallel arxivlashda Prisma P2025; (4) `searchPaymentStudents` ismdagi raqamni telefon deb qidirardi (Phase 2 testi tasodifiy `rand` ga bog'liq bo'lib qolgan edi) — tuzatildi.

### Phase 4 — guruhlar va aqlli jadval

Hammasi izolyatsiyalangan mahalliy bazada (`exxo_upgrade`); production'ga ulanilmagan.

| Tekshiruv | Buyruq | Natija |
| --- | --- | --- |
| Birlik testlari | `npm test` | **459 / 459** o'tdi (Phase 3: 433 + 26 yangi: `group-schedule`) |
| Tur tekshiruvi | `npx tsc --noEmit` | xatosiz |
| Lint | `npx eslint src` | xatosiz |
| Build | `DATABASE_URL=<izolyatsiyalangan> npx next build`, sxema `prisma db push` (`--accept-data-loss`siz) | muvaffaqiyatli |
| HTTP integratsiya (Phase 4) | `scripts/integration/phase4-groups.mjs` | **126 / 126** o'tdi |
| HTTP integratsiya (regressiya) | `phase3-students.mjs`, `phase2-payments.mjs`, `phase1-pricing-report.mjs` | **408 / 408**, **156 / 156**, **91 / 91** o'tdi (yangi guruhga qo'shish tekshiruvi bilan) |
| Brauzer tekshiruvi (Chromium, vaqtinchalik skript, repoga kirmaydi) | guruhlar, dars jadvali, guruh profili, mobil | **26 / 26** o'tdi, brauzer xatolari yo'q |

**HTTP integratsiya qamrovi:** guruh yaratish/tahrirlash (kunlar kombinatsiyasi, yakshanba, kun bo'yicha vaqt, eski `daysOfWeek` formatidagi so'rov, sana/sig'im tekshiruvi, sig'imni a'zolar sonidan pastga tushirib bo'lmaydi); o'qituvchi va xona to'qnashuvi (sana oralig'i bilan); kutish ro'yxati (qo'shish/o'chirish, takror, guruhga qo'shilganda avtomatik chiqadi); to'lgan guruh va yakunlangan guruhga qo'shish 409; o'quvchi to'qnashuvi; istisnolar (bekor, ko'chirish, o'rinbosar, qo'shimcha, qoplash; band o'rinbosar 409; bir sanaga bitta istisno); bayramlar (markaz va filial, takror, ko'rinishlar); `/api/schedule` kun/hafta/oy va filtrlar; nusxalash; bitirish (hisoblash to'xtaydi, o'quvchilar va hisoblar saqlanadi); profil va 10 bo'lim; o'qituvchi doirasi (boshqa o'qituvchi nomi sizib chiqmaydi); markazlararo izolyatsiya; huquqlar; jurnal.

**Brauzer ssenariylari:** guruhlar sahifasi (yakshanbali jadval, sig'im 2/2); dars jadvali (kun/hafta/oy, bayram belgisi); guruh profili (10 bo'lim xatosiz ochiladi, o'quvchilar ro'yxati, to'lgan belgisi); mobil (390 px) da uch sahifada ham gorizontal siljish yo'q.

**Topilgan va tuzatilgan:** (1) o'qituvchi rolida kalendar to'qnashuvlari boshqa o'qituvchi guruhi nomini sizdirishi mumkin edi: endi ikkala dars ham ko'rinadigan bo'lsa ko'rsatiladi; (2) arxivlangan eski nomli guruhni tahrirlash/arxivlash takror nom qoidasiga to'qnashmasligi uchun qoida faqat faol guruh yoki nom o'zgarganda ishlaydi; (3) yakunlangan guruhni qayta faollashtirishda bitiruv sanasi tozalanadi.

**Cheklovlar (halol holat):** Telegram bot va portallar jadvali eski xulosa ustunlaridan o'qiydi (istisnolarni hisobga olmaydi); `LessonSession` (davomat) istisnolar bilan bog'lanmagan; real foydalanuvchilar bilan ko'p qurilmali sinov o'tkazilmagan.

### Phase 5 — kengaytirilgan hisoblash

Hammasi izolyatsiyalangan mahalliy bazada (`exxo_upgrade`); production'ga ulanilmagan.

| Tekshiruv | Buyruq | Natija |
| --- | --- | --- |
| Birlik testlari | `npm test` | **481 / 481** o'tdi (Phase 4: 459 + 22 yangi: `billing-cycles`) |
| Tur tekshiruvi | `npx tsc --noEmit` | xatosiz |
| Lint | `npx eslint src` | xatosiz |
| Build | `DATABASE_URL=<izolyatsiyalangan> npx next build`, sxema `prisma db push` (`--accept-data-loss`siz) | muvaffaqiyatli |
| HTTP integratsiya (Phase 5) | `scripts/integration/phase5-billing.mjs` | **81 / 81** o'tdi |
| HTTP integratsiya (regressiya) | `phase4-groups.mjs`, `phase3-students.mjs`, `phase2-payments.mjs`, `phase1-pricing-report.mjs` | **126 / 126**, **408 / 408**, **156 / 156**, **91 / 91** o'tdi |
| Brauzer tekshiruvi (Chromium, vaqtinchalik skript, repoga kirmaydi) | kurs/guruh formalari, sozlamalar, oldindan ko'rish, o'quvchi profili, fon ishlari, davomat | **25 / 25** o'tdi, brauzer xatolari yo'q |

**HTTP integratsiya qamrovi:** davr maydonlari tekshiruvi (noma'lum tur, necha oy majburiy, kunlik davrda hisoblash kuni, 366 chegarasi; eski formatdagi tahrir sozlamani o'chirmaydi; bo'sh = meros); siyosat API (standart, chegaralar, huquq 403, jurnal, `billAbsentLessons` bilan aralashmaydi); oldindan ko'rish hech narsa yozmaydi va haqiqiy ishga tushirish bilan bir xil son beradi; chorak (1 davr), har 30 kun (uzluksiz 2 davr), maxsus 14 kun (guruh kursni bosadi), `uniqueKey` shakli; qayta va parallel (3 ta) ishga tushirish takroriy hisob yaratmaydi; balans; hisoblash kuni va birinchi davr qoidalari (mustaqil JS hisobi bilan solishtirilgan PRORATE, FULL, FREE) va kalendar oyga ham qo'llanishi; kalendar oy ↔ chorak almashtirishda ikki marta hisoblanmaslik (ikkala yo'nalish); guruhdan chiqish va muzlatishda davr hisobidan qaytarish; uzrli/uzrsiz kelmaslik va `excusedBilled`; bayram qoidasi SKIP; fon ishlari (ro'yxat, maydonlar, qayta urinish: 409/400/404/403/401, markazlararo izolyatsiya, asl yozuv o'zgarmaydi); cron `CRON_SECRET`siz 401.

**Brauzer ssenariylari:** kurs kartochkasida davr; yangi kurs formasida davr maydonlari (necha oy tanlansa uzunlik maydoni chiqadi); kurs tahriri saqlanadi; guruh kartochkasida meros davr; Sozlamalarda siyosat (birinchi davr, imtiyozli kunlar) bazaga saqlanadi; "Muddati kelganlarni hisoblash" → oldindan ko'rish (summa, muddat, hech narsa yozilmagan) → tasdiqlash → hisob yozildi → qayta ko'rish bo'sh; o'quvchi profilida davr oralig'i; Fon ishlari sahifasi (ustunlar, xato tafsiloti, qayta urinish, menyu bandi); davomatda "Uzrli sabab bilan" saqlanadi; o'qituvchi Fon ishlari sahifasiga kira olmaydi.

**Topilgan va tuzatilgan (tekshiruv jarayonida):** skriptdagi xatolar (kursni tahrirlash `PATCH`, muzlatish 201, qayta urinish kutilgan soni) — mahsulot xatosi topilmadi; interfeys: oldindan ko'rish jadvali ustuni sarlavhasi kesilib qolgani uchun "Muddati" deb qisqartirildi.

**Cheklovlar (halol holat):** imtiyozli kun qarzdorlik tasnifiga ulanmagan (Phase 6); avtomatik hisoblash production'da `BILLING_AUTO_CHARGE` ga bog'liq (tekshirilmagan: real cron muhiti); `job_runs` tozalanmaydi (saqlash muddati yo'q); real foydalanuvchilar bilan ko'p qurilmali sinov o'tkazilmagan.

### Phase 6 — qarzdorlar CRM

Hammasi izolyatsiyalangan mahalliy bazada (`exxo_upgrade`); production'ga ulanilmagan. SMS sinov rejimida (haqiqiy SMS ketmaydi).

| Tekshiruv | Buyruq | Natija |
| --- | --- | --- |
| Birlik testlari | `npm test` | **497 / 497** o'tdi (Phase 5: 481 + 16 yangi: `debt-aging`) |
| Tur tekshiruvi | `npx tsc --noEmit` | xatosiz |
| Lint | `npx eslint .` | xatosiz (2 ta ogohlantirish: eski kodda ishlatilmagan o'zgaruvchilar, bu bosqichga aloqasi yo'q) |
| Build | `DATABASE_URL=<izolyatsiyalangan> npx next build`, sxema `prisma db push` (`--accept-data-loss`siz) | muvaffaqiyatli |
| HTTP integratsiya (Phase 6) | `scripts/integration/phase6-debtors.mjs` | **97 / 97** o'tdi |
| HTTP integratsiya (regressiya) | `phase5-billing.mjs`, `phase4-groups.mjs`, `phase3-students.mjs`, `phase2-payments.mjs`, `phase1-pricing-report.mjs` | **81 / 81**, **126 / 126**, **408 / 408**, **156 / 156**, **91 / 91** o'tdi |
| Brauzer tekshiruvi (Chromium, vaqtinchalik skript, repoga kirmaydi) | qarzdorlar sahifasi, kartochka, eslatma, o'qituvchi, mobil (390px) | **25 / 25** o'tdi, brauzer xatolari yo'q |

**HTTP integratsiya qamrovi:** huquqlar (kirmagan 401, o'qituvchi 403 — hamma endpoint); ro'yxat (eski maydonlar saqlangan, qarzsiz o'quvchi kirmaydi, tartib eng eski qarz birinchi); qarz yoshi (8–15, eng eski hisob yopilgan holda 1–7, eski qarz 31–60, 60+, kelajak davr "muddati kelmagan"), hisobot oraliqlari yig'indisi jami qarzga teng; filtrlar (oraliq, holat, mas'ul/mas'ulsiz, buzilgan va'da, bog'lanish vaqti, qidiruv) va noto'g'ri qiymatlarga 400; eski `PATCH` (holat+izoh, eski "Rad etdi" holati) ishlaydi va tarixga yozadi; bog'lanishni yozish tekshiruvlari (va'da sanasiz, o'tmishdagi keyingi sana, noto'g'ri kanal/summa, qo'lda "eslatma" kanali, begona/noto'g'ri mas'ul, begona o'quvchi) rad etilganda tarixga yozilmaydi; tarix faqat qo'shiladi (eski qator o'zgarmaydi, qarz miqdori saqlanadi); sana yuborilmasa avvalgisi saqlanadi, "Hal qilindi" tozalaydi, mas'ulni olib tashlash; buzilgan va'da va bog'lanish vaqti; kartochka (eski qarz tafsiloti: 500 000 / to'langan 150 000 / qoldiq 350 000, qisman to'lov tarixi, to'lanmagan hisoblar, tarix, 404 begona markaz); bog'lanishdan keyingi to'lov "qisman to'langan" belgisi, holat avtomatik o'zgarmaydi; imtiyozli kunlar qarz yoshiga ta'siri; ommaviy eslatma (validatsiya, hisob-kitob hech narsa yozmaydi, tasdiqsiz 400, son o'zgarsa 409, 3 ta xabar, `MessageLog` yozuvlari, tarixga "eslatma" yozuvi, holat o'zgarmaydi), takror himoyasi (cooldown, cooldown 0 da kunlik kalit, dublikat yo'q), maxsus matn o'zgaruvchilari, begona markaz o'quvchisiga yuborilmaydi, B markaz ro'yxati izolyatsiyasi; CRM amallari hisob va to'lovlar sonini o'zgartirmadi; jurnal yozuvlari.

**Brauzer ssenariylari:** ro'yxat (3 qarzdor, 6 qarz yoshi kartochkasi, summalar, ustunlar, eski qarz izohi); oraliq kartochkasi bosilsa filtr (aria-pressed) va qayta bosilsa tozalanadi; kartochka (qarz va yosh); bog'lanishni saqlash (holat, va'da, keyingi sana, mas'ul, izoh bazada); tarix; qarz tafsiloti; eski qarz tafsiloti; hammasini tanlash, eslatma hisob-kitobi (hech narsa yuborilmaydi), yuborish (3 ta xabar), qayta urinishda "yaqinda eslatma olgan" va yuborish tugmasi yo'q; o'qituvchi sahifaga kira olmaydi; mobil kenglik.

**Topilgan va tuzatilgan (tekshiruv jarayonida):** (1) mobil (390px) da sahifa kengligi oshib ketardi: jadvaldagi yashirin ("sr-only") sarlavha ustuni aylantirish konteyneridan chiqib ketgan edi (eski kodda ham mavjud, faqat huquqli rolda ko'rinardi) — konteynerga `relative` qo'shildi; (2) skript va interfeys turlari qarz yoshi oralig'ini obyekt deb kutgan, server esa kalit qaytaradi — skript va turlar moslandi (mahsulot xatosi emas).

**Cheklovlar (halol holat):** qarz yoshi bo'yicha alohida hisobot sahifasi/Excel yo'q (hisobot qarzdorlar sahifasida kartochkalar sifatida); takror kaliti kunlik bo'lgani uchun muvaffaqiyatsiz xabar shu kuni qayta yuborilmaydi; eslatma yuborish real SMS/Telegram provayderi bilan sinalmagan (sinov rejimi); ota-ona eslatmasi `toParents` bilan mavjud ota-ona yozuvlariga tayanadi (alohida sinalmagan); avtomatik holat o'zgarishi (masalan to'lov kelganda "qisman to'langan") ataylab qilinmagan; ko'p qurilma/real foydalanuvchi sinovi o'tkazilmagan.

### Phase 7 — savdo CRM (lidlar)

Hammasi izolyatsiyalangan mahalliy bazada (`exxo_upgrade`); production'ga ulanilmagan.

| Tekshiruv | Buyruq | Natija |
| --- | --- | --- |
| Birlik testlari | `npm test` | **511 / 511** o'tdi (Phase 6: 497 + 14 yangi: `lead-core`) |
| Tur tekshiruvi | `npx tsc --noEmit` | xatosiz |
| Lint | `npx eslint .` | xatosiz |
| Build | izolyatsiyalangan bazada `npx next build`, `prisma db push` (`--accept-data-loss`siz) | muvaffaqiyatli |
| HTTP integratsiya (Phase 7) | `scripts/integration/phase7-leads.mjs` | **107 / 107** o'tdi |
| Regressiya | `phase1` … `phase6` | **91, 156, 408, 126, 81, 97** — hammasi o'tdi |
| Brauzer (Chromium, vaqtinchalik skript) | kanban, sudrab-tashlash, rad sababi, kartochka tarixi, forma sozlamasi, hisobot, ommaviy forma (mobil), mobil kanban | **12 / 12** (3 ta ishga tushirishdan 2 tasida; 1 tasida sudrab-tashlash qadami tasodifiy o'tmadi: Playwright'ning HTML5 drag-drop'i yaratishdan keyingi qayta yuklash bilan to'qnashdi, qayta urinishda o'tdi) |

**Topilgan va tuzatilgan:** takrorsiz yaratishdagi advisory lock `$queryRaw` bilan `void` qaytarib yiqilardi → `$executeRaw`; ommaviy sahifa `cacheComponents` build'ida `params` uchun Suspense talab qildi; integratsiya testidagi xato (qayta ochilgan lidda sabab tozalanadi — to'g'ri xulq).

**Qamrov:** 401/403/404 (hamma endpoint), markazlararo izolyatsiya (lid, bosqich, forma, kalit), bosqich guard'lari, kanban status sinxroni, sabab majburiyligi, eski mijoz moslik (status/source, DELETE=arxiv), teg/eslatma/sinov/tarix, parallel takror (5 ta so'rov → 1 lid), arxiv/tiklash, aylantirish (parol bir marta, parallel, band telefon), statistika, ommaviy forma (validatsiya, bot tuzog'i, tezlik 429, takrorda bir xil javob), API (kalit, bekor qilingan, scope, tezlik, tenant faqat kalitdan), Excel orqali kirgan lidlarni avtomatik bog'lash.

**Cheklovlar (halol holat):** sinov darsi hozircha minimal (`trialAt`; natija/davomat/guruhga qo'shish Phase 8); eslatma vaqti kelganda avtomatik xabar yo'q (faqat filtr va hisoblagich, Phase 18); real SMS/Telegram, Instagram/Meta bilan integratsiya sinalmagan; ijtimoiy tarmoq AI agenti lid yaratmaydi; kanban `take: 1000` lid bilan cheklangan; brauzer tekshiruvi tasodifiy uzilishi (yuqorida).
