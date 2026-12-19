# EXXO CRM — o'zgarishlar jurnali

Yangi yozuvlar tepaga qo'shiladi. Har bosqich alohida commit.

## Phase 7 — Savdo CRM va lidlar (2026-12-19)

**Muammo.** Lid voronkasi 5 ta qattiq kodlangan bosqich, `select` orqali ko'chirish va qattiq o'chirishdan iborat edi: tarix, mas'ul, teg, eslatma, rad sababi, arxiv, manba/kampaniya hisoboti, ommaviy forma va qabul API'si yo'q; takror tekshiruvi parallel so'rovlarda yorilardi.

**Yangi:**
- **Sozlanadigan bosqichlar, manbalar, rad sabablari** (faqat ADMIN: `settings:edit`). Har bosqich 5 ta eski turdan biriga bog'langan; `Lead.status` shuning nusxasi bo'lib qoladi (KPI, dashboard, xabarlar, AI o'zgarmadi). Lidi bor yoki turi bo'yicha oxirgi faol bosqichni olib tashlab bo'lmaydi.
- **Kanban:** kartani sudrab bosqichga tashlash (rad etishda sabab oynasi), klaviatura/mobil uchun bosqich tanlagichi; qidiruv, manba/mas'ul/teg/eslatma filtrlari; arxiv ko'rinishi.
- **Lid kartasi:** tahrirlash, mas'ul menejer, teglar (≤10), keyingi bog'lanish eslatmasi, sinov darsi vaqti, UTM/maxsus maydonlar, **faoliyat tarixi** (yaratilish, bosqich, izoh, qo'ng'iroq, eslatma, mas'ul, teg, arxiv, sinov, aylantirish, takroriy so'rov).
- **Takror aniqlash:** oxirgi 9 raqam bo'yicha, Postgres advisory lock bilan (parallel so'rovlarda ham bitta lid).
- **Arxiv/tiklash:** eski `DELETE /api/leads` endi arxivlaydi; to'liq o'chirish `?hard=1` faqat arxivdagi lid uchun.
- **O'quvchiga aylantirish:** o'quvchi kodi, vaqtinchalik parol (javobda bir marta, `no-store`), tarif limiti, band telefon va parallel bosishdan himoya.
- **Marketing atributsiyasi:** UTM maydonlari; hisobot: manba, kampaniya, UTM manba, voronka, konversiya, rad sabablari.
- **Ommaviy forma** `/f/<manzil>` va **qabul API'si** `POST /api/public/leads` (`docs/LEAD_API.md`): kalit (xesh saqlanadi, bir marta ko'rsatiladi), scope, tezlik chegarasi, validatsiya, takrordan himoya, bot tuzog'i.

**Sxema (faqat qo'shimcha):** `leads` ga ixtiyoriy ustunlar; yangi jadvallar `lead_stages`, `lead_sources`, `lead_lost_reasons`, `lead_activities`, `lead_api_keys`, `lead_forms`. Mavjud lidlar birinchi ochilishda avtomatik bosqich/manbaga bog'lanadi (Excel orqali kirganlar ham).

**Eski mijozlar uchun moslik:** `PATCH {status}` va `POST {source}` ishlaydi; `status=LOST` sababsiz ham qabul qilinadi.

**Qoldirilgan:** sinov darsi natijasi/davomati (Phase 8); eslatma vaqti kelganda avtomatik xabar (Phase 18); ijtimoiy tarmoq botidan lid yaratish; Excel importida UTM/teg; lid bosqichlari bo'yicha ruxsatlar.

## Phase 6 — Qarzdorlar CRM (2026-12-19)

**Muammo.** Qarzdorlar sahifasida har o'quvchiga faqat bitta holat va izoh bor edi: tarix, mas'ul menejer, oxirgi/keyingi bog'lanish, va'da sanasi yo'q; qarz qancha vaqtdan beri turgani ko'rinmasdi; eski qarz tafsiloti va qisman to'lov tarixi qarzdor kartochkasida yo'q; ommaviy eslatma umumiy xabarlar bo'limiga bog'liq edi; imtiyozli kunlar (Phase 5) hech qayerda ishlatilmasdi.

**Yangi:**
- **Aloqa holatlari:** Bog'lanilmagan, Javob bermadi, Bog'lanildi, To'lashga va'da berdi, Qisman to'langan, To'lov kechiktirildi, Hal qilindi (eski "Rad etdi" saqlangan).
- **Qarzdor kartochkasi** ("Ochish"): bog'lanishni yozish (holat, kanal, izoh, va'da sanasi va summasi, keyingi bog'lanish sanasi, mas'ul menejer), qarz tafsiloti (to'lanmagan hisoblar o'z yoshi bilan), eski qarz tafsiloti (jami / to'langan / qoldiq), oxirgi to'lovlar ("bog'lanishdan keyin" belgisi bilan), to'liq bog'lanish tarixi va yuborilgan eslatmalar.
- **Qarz yoshi:** 1–7, 8–15, 16–30, 31–60, 60 kundan ortiq (+ muddati kelmagan) kartochkalari (summa va o'quvchilar soni; bosilsa filtr). To'lov qoldiqni eng eski hisobdan yopadi; muddat = davr boshi + imtiyozli kunlar.
- **Filtrlar va hisoblagichlar:** holat, mas'ul (yoki "mas'ulsiz"), qarz yoshi, "bog'lanish vaqti kelgan", "buzilgan va'dalar"; ro'yxat eng eski qarz birinchi.
- **Ommaviy eslatma:** qarzdorlarni tanlab SMS/Telegram (o'quvchi va/yoki ota-ona), ixtiyoriy matn; avval hisob-kitob (necha qarzdor/xabar, qancha o'tkazib yuborildi), keyin tasdiqlash. Takror eslatmadan himoya: sozlanuvchi muddat (standart 3 kun) va kunlik takrorlanmas kalit.

**O'zgargan (orqaga moslik):** `GET /api/finance/debtors` eski maydonlarni saqlaydi va yangilarini qo'shadi; `PATCH` (`studentId`, `contactStatus`, `note`) avvalgidek ishlaydi, endi har saqlash tarixga ham yoziladi. CRM balans, hisob va to'lovlarni o'zgartirmaydi.

**Sxema (faqat qo'shimcha):** `debtor_notes` ga `responsible_id`, `last_contact_at`, `next_contact_at`, `promised_date`, `promised_amount`; yangi jadval `debtor_contacts` (faqat qo'shiladi). `db push` `--accept-data-loss`siz.

**Tekshiruv:** 497 birlik testi, 97 + 81 + 126 + 408 + 156 + 91 HTTP tekshiruv, 25 brauzer tekshiruvi. Tafsilot: `EXXO_TEST_RESULTS.md`.

**Qoldirilgan:** qarz yoshi bo'yicha alohida hisobot sahifasi/Excel; muvaffaqiyatsiz eslatmani shu kuni qayta yuborish; holatni avtomatik o'zgartirish ataylab qilinmagan; qarzdor topshiriqlari (Phase 12).

**Qaytarish:** commit'ni `git revert` qiling; sxema qo'shimcha bo'lgani uchun ma'lumot saqlanadi. Eski commit'ni qayta build qilmang (`db push` yangi ustun/jadvalni tashlashga urinadi): Vercel'ning oldingi deploy'iga qayting.

## Phase 5 — Kengaytirilgan hisoblash (2026-12-19)

**Muammo.** Hisoblash faqat kalendar oy, darsbay va paket bo'yicha edi: har 30 kun, chorak, yil, necha oy, maxsus oraliq va hisoblash kuni yo'q; birinchi davr, bayram va uzrli kelmaslik qoidalari sozlanmasdi; hisoblash darhol yozilardi (oldindan ko'rish yo'q); cron natijasi JSON'da qolib ketardi (monitoring va qayta urinish yo'q); hisob va uning muzlatish qaytarishi alohida yozilardi.

**Yangi:**
- **Davrlar:** kurs yoki guruhda "Hisoblash davri": Har 30 kun, Bir necha oy, Chorak, Yillik, Maxsus oraliq (kun), ixtiyoriy hisoblash kuni (1–28). Guruh kursni bosadi; bo'sh = kalendar oy (eski xatti-harakat). Narx bitta davr uchun. Yangi hisob turi `PERIOD`.
- **Markaz siyosati** (Sozlamalar → Hisob-kitob → "Hisoblash qoidalari"): birinchi davr (mutanosib / to'liq / tekin), bayram kunlari (hisoblansin / chiqarilsin), uzrli kelmagan darslar hisoblansinmi, imtiyozli kunlar.
- **Uzrli kelmaslik:** davomatda "Kelmadi" uchun "Uzrli sabab bilan" belgisi.
- **Oldindan ko'rish:** "Muddati kelganlarni hisoblash" avval nima yozilishini ko'rsatadi (o'quvchi, guruh, davr, summa, to'lov muddati, tur bo'yicha jami); tasdiqlansa aynan shu yoziladi.
- **Fon ishlari** (`/dashboard/jobs`): har ishga tushirish uchun nom, boshlanish, tugash, davomiylik, holat, qayta ishlangan/xato soni, xato tafsiloti va "Qayta urinish" (hisoblash va avtomatik xabarlar). Kunlik cron va qo'lda ishga tushirish yoziladi.
- Davr hisobi o'quvchi profilida davr oralig'i bilan ko'rinadi.

**O'zgargan (orqaga moslik):** davr berilmagan kurs/guruhlar uchun hisoblash o'zgarmagan (`MONTH`). `POST /api/finance/charges` javobiga `failed`, `jobId`, `status` qo'shildi (eski maydonlar saqlangan). `runDueCharges` a'zolik bo'yicha xatolarni yutmasdan sanaydi. Hisob yaratish va boshlang'ich muzlatish qaytarishi bitta tranzaksiyada. `POST /api/attendance` ixtiyoriy `excused` qabul qiladi. `GET/PATCH /api/settings/billing` `policy` bilan kengaytirildi (`billAbsentLessons` avvalgidek).

**Sxema (faqat qo'shimcha):** `courses` va `groups` ga `billing_cycle`, `cycle_length`, `billing_day`; `centers.billing_policy` (JSON); `attendances.excused` (standart false); jadval `job_runs`. `db push` `--accept-data-loss`siz.

**Tekshiruv:** 481 birlik testi, 81 + 126 + 408 + 156 + 91 HTTP tekshiruv, 25 brauzer tekshiruvi. Tafsilot: `EXXO_TEST_RESULTS.md`.

**Qoldirilgan:** imtiyozli kun qarzdorlik tasnifiga ulanmagan (Phase 6); avtomatik hisoblash avvalgidek `BILLING_AUTO_CHARGE=1` ortida; davr turini almashtirganda chegarada kichik hisoblanmagan oraliq qolishi mumkin (ikki marta hisoblash esa yo'q); `job_runs` tozalash muddati yo'q; post joylash ishi faqat ko'rinadi (qayta urinish yo'q).

**Qaytarish:** commit'ni `git revert` qiling, lekin avval davrli kurs/guruhlarni "Kalendar oy"ga qaytaring (eski kod ularning davr narxini har oy yozadi). Eski commit'ni qayta build qilmang (`db push` yangi ustun/jadvalni tashlashga urinadi): Vercel'ning oldingi deploy'iga qayting.

## Phase 4 — Guruhlar va aqlli jadval (2026-12-19)

**Muammo.** Dars kunlari faqat 3 tayyor naqshdan tanlanardi (yakshanba yo'q), hamma kun uchun bitta vaqt, guruhning sanalari, sig'imi, kutish ro'yxati, yordamchi o'qituvchisi yo'q edi. Dars bekor qilish/ko'chirish/o'rinbosar, bayramlar, kalendar va o'quvchi to'qnashuvi tekshiruvi yo'q, guruh profili va bitiruv ham yo'q edi (F-12).

**Yangi:**
- **Jadval muharriri:** istalgan hafta kunlari (yakshanba ham), har kun uchun alohida boshlanish/tugash vaqti, tayyor naqshlar, birinchi kunni qolganlariga nusxalash.
- **Guruh:** boshlanish/tugash sanasi, sig'im va bandlik foizi, yordamchi o'qituvchi, o'quv holati (Rejalashtirilgan / Davom etmoqda / Yakunlangan), kutish ro'yxati (to'lgan guruhga qo'shishda taklif qilinadi; o'quvchi guruhga qo'shilganda ro'yxatdan chiqadi), nusxalash (yangi nom/o'qituvchi/xona/jadval/sanalar, o'quvchilarsiz, Rejalashtirilgan), bitirish (hisoblash to'xtaydi; o'quvchilar va hisoblar tarixi saqlanadi, qayta faollashtirish mumkin).
- **To'qnashuv tekshiruvi:** o'qituvchi va xona (haftalik naqsh, sana oralig'i bilan), o'quvchi (guruhga qo'shish va ko'chirishda) va sana darajasida (istisnolar bilan) serverda.
- **Istisnolar:** bekor qilingan, ko'chirilgan, o'rinbosar o'qituvchi, qo'shimcha va qoplash darslari; bayramlar (butun markaz yoki filial).
- **Dars jadvali** (`/dashboard/schedule`): kun / hafta / oy kalendari, filial, o'qituvchi va xona filtrlari (o'qituvchi jadvali, xona jadvali, filial jadvali), to'qnashuv ogohlantirishi, dars oynasi, bayramlar oynasi. O'qituvchi faqat o'z (yoki yordamchi bo'lgan) guruhlarini ko'radi.
- **Guruh profili** (`/dashboard/groups/{id}`): sarlavha (jadval, o'qituvchi, xona, davr, bandlik), yaqin 14 kun darslari va 10 bo'lim: O'quvchilar, Davomat, Baholar, Uy vazifalari, Imtihonlar, Onlayn testlar, Ballar, Chegirmalar, Moliyaviy xulosa, Tarix. Imtihonlar va Ballar hozircha halol izoh bilan turadi (Phase 11 / 14). Bo'limlar huquqqa qarab serverda tanlanadi.
- Menyuga "Dars jadvali".

**O'zgargan (orqaga moslik):** `POST/PATCH /api/groups` yangi `schedule` obyektini qabul qiladi, eski `daysOfWeek/startTime/endTime` so'rovlari ishlaydi (yangi jadvalga aylantiriladi). `Group.daysOfWeek/startTime/endTime` ustunlari hosila xulosa sifatida to'ldirib boriladi, shuning uchun hisoblash, Telegram bot, AI va portallar o'zgarishsiz ishlaydi. Guruhga o'quvchi qo'shish/ko'chirish: yakunlangan guruh, to'lgan sig'im yoki haftalik to'qnashuv bo'lsa 409. Guruh tahrirlash oynasidan kun/vaqt maydonlari olib tashlandi (Jadval va sig'im oynasi bor). `src/lib/group-rules.ts` olib tashlandi: tekshiruv `checkGroupScheduleRules` da.

**Sxema (faqat qo'shimcha):** enum `GroupAcademicStatus`; `groups` ga `schedule_json`, `start_date`, `end_date`, `capacity`, `assistant_teacher_id`, `academic_status` (standart ACTIVE), `graduated_on`; jadvallar `group_waitlist`, `holidays`, `lesson_exceptions`. `db push` `--accept-data-loss`siz.

**Tekshiruv:** 459 birlik testi, 126 + 408 + 156 + 91 HTTP tekshiruv, 26 brauzer tekshiruvi. Tafsilot: `EXXO_TEST_RESULTS.md`.

**Qoldirilgan:** dars istisnolari davomat sahifasidagi `LessonSession` bilan bog'lanmagan (davomat sanani o'zi tanlaydi); Telegram bot/portal jadvali hali eski xulosa ustunlaridan o'qiydi (bayram/bekor qilishni hisobga olmaydi); kalendarda sudrab ko'chirish yo'q; guruh profilidan jadval/kutish ro'yxatini tahrirlash «Guruhlar» sahifasida.

**Qaytarish:** commit'ni `git revert` qiling. Yangi ustun va jadvallar eski kodga halaqit bermaydi; eski commit'ni qayta build qilmang (`db push` ularni tashlashga urinadi), Vercel'ning oldingi deploy'iga qayting.

## Phase 3 — O'quvchilar bo'limi (2026-12-19)

**Muammo.** O'quvchilar umumiy foydalanuvchilar jadvalida edi; profil faqat moliya ko'rinishida bo'lib, jins, surat, manzil, bir nechta vasiy, teg, qo'shimcha maydon, shartnoma va kirish kartasi yo'q edi. Arxivlash faqat hisobni o'chirib qo'yish edi (kirish huquqi bilan aralashgan), muzlatishni sanadan davom ettirib bo'lmasdi.

**Yangi:**
- **O'quvchilar** sahifasi: qidiruv (ism, telefon, ID, teg), 9 filtr sonlari bilan (Hammasi, O'qiyotganlar, Guruhsiz, Sinov, Muzlatilgan, Chegirmali, Qarzdorlar, Bitirganlar, Arxiv), filial/teg/tartib, sahifalash, Excel, qo'shimcha maydonlar sozlash, yaratish oynasi (parolni tizim yaratadi va kartani darhol chop etish mumkin).
- **Profil, 15 bo'lim:** Umumiy, Guruhlar, Davomat, Baholar, Uy vazifalari, Imtihonlar, Onlayn testlar, To'lovlar va hisoblar, Chegirmalar, Hujjatlar, Ballar va tangalar, Kutubxona, Xabarlar, Faoliyat tarixi, Izohlar. Ko'rinish huquqqa qarab serverda; Imtihonlar/Ballar/Kutubxona hozircha halol izoh bilan turadi. To'lovlar va Chegirmalar mavjud moliya kartochkasini ishlatadi (mantiq takrorlanmadi).
- **Amallar:** to'lov qabul qilish, guruhga qo'shish, boshqa guruhga ko'chirish, guruhdan chiqarish, boshqa filialga ko'chirish, muzlatish, a'zolikni davom ettirish, chegirma, shartnoma yaratish va chop etish (A4), kirish kartasini chop etish (90×58), o'quv holatini o'zgartirish, arxivlash (sabab majburiy), tiklash.
- **Akademik holat va hisob faolligi mustaqil:** holat (`StudentStatus`) o'zgarsa kirish huquqi o'zgarmaydi; hisobni faolsizlantirish alohida (arxivlash huquqi bilan).
- **Ota-onalar:** bir nechta kontakt, asosiy belgi; bog'langan ota-ona hisoblari ko'rinadi. **Izohlar:** mahkamlash, muallif/moderator huquqi. **Hujjatlar:** fayl yuklash (PDF/rasm/Word, 5 MB, tarkibi tekshiriladi), raqamli shartnoma (SH-YYYY-NNNN, markaz bo'yicha ketma-ket).
- `POST /api/students/{id}/billing` `resumeFreeze`; `GET /api/students/{id}/group-options`.
- Umumiy `printHtml` (`src/lib/print-html.ts`): chek, kirish kartasi va shartnoma bitta mexanizm.
- Menyuga "O'quvchilar"; `/dashboard/users/{id}` yangi profilga yo'naltiriladi; eski havolalar (Moliya, Qarzdorlar, Guruhlar, Xabarlar, Foydalanuvchilar) yangilandi.

**O'zgargan (orqaga moslik):** `/api/users` POST ixtiyoriy profil maydonlari va `generatePassword` ni qabul qiladi (eski so'rovlar ishlaydi); guruhga o'quvchi qo'shishda arxivdagi o'quvchi 409 qaytaradi; to'lov qidiruvida telefon bo'yicha qidiruv kamida 3 raqamda ishlaydi.

**Sxema (faqat qo'shimcha):** enum `StudentStatus`; `users` ga `gender`, `phone2`, `address`, `school`, `grade_level`, `shift`, `registered_on`, `photo_path`, `student_status` (standart ACTIVE), `status_changed_at`, `status_reason`, `tags`, `custom_fields`; jadvallar `student_guardians`, `student_notes`, `custom_field_defs`, `student_documents`. `db push` `--accept-data-loss`siz.

**Tuzatildi:** tab endpointlarida o'qituvchi doirasi, `isCalendarYmd`, parallel arxivlashda P2025, to'lov qidiruvida ismdagi raqam.

**Tekshiruv:** 433 birlik testi, 408 + 156 + 91 HTTP tekshiruv, brauzer ssenariylari. Tafsilot: `EXXO_TEST_RESULTS.md`.

## Phase 2 — To'lovlar: qidiruv, bo'lib to'lash, maqsad, qaytarish tarixi, bekor qilish (2026-12-19)

**Muammo.** To'lov formasi server xatosini yutardi (F-01) va birinchi o'quvchini o'zi tanlardi (F-10). To'lovni qattiq o'chirish va joyida tahrirlash mumkin edi, chek esa eski qiymatda qolardi (F-03, F-04). Qaytarish bitta yig'indi sifatida ustiga yozilardi, tarixi va cheki yo'q, parallel qaytarishda yangilanish yo'qolishi mumkin edi (F-05). Takror to'lovdan himoya "tekshir-so'ng-yoz" edi (F-06). Uzum, maxsus usul, maqsad, bo'lib to'lash va chegirma sababi yo'q edi (F-08), to'lovni kim kiritgani saqlanmasdi (F-09).

**Yangi:**
- **To'lov oynasi** (`PaymentModal`; Moliya va o'quvchi profili uchun bitta): o'quvchi qidiruvi (ism, telefon yoki ID; natijada balans va guruhlar; avtomatik tanlash yo'q), summa (ming ajratgich), usul, maqsad, guruh belgisi, oy, izoh, chegirma (sabab bilan), xulosa ("Balans: eski → yangi"), server xatolari ko'rinadi. Profildan ochilsa o'quvchi oldindan tanlangan.
- **Bo'lib to'lash:** 6 tagacha qator (naqd + Uzum + ...). Har qator alohida `Payment` yozuvi (umumiy `batchId`), bitta umumiy chek va bitta bildirishnoma; bekor qilish butun to'plamga tegadi.
- **Usullar:** Uzum va "Boshqa" (foydalanuvchi nomi bilan; hisobotda alohida qator). **Maqsadlar:** o'qish to'lovi, ro'yxatdan o'tish, kitob va materiallar, imtihon, boshqa. Faqat "o'qish to'lovi" o'quvchi balansini oshiradi; qolganlari kirim, lekin o'qish qarzini yopmaydi.
- **Qaytarish:** har biri alohida `PaymentRefund` (summa, usul, sabab, kim, vaqt) va alohida "Qaytarish cheki" (umumiy chek raqamlari ketma-ketligida); qisman va to'liq. Qaytarish atomik (shartli `UPDATE`): parallel qaytarishlar to'lov summasidan oshmaydi.
- **Bekor qilish (void):** to'lov o'chirilmaydi, sabab bilan "bekor qilingan" bo'ladi va kirim hamda balansdan chiqadi. Qaytarilgan to'lovni bekor qilib bo'lmaydi.
- **Takrordan himoya:** brauzer har to'lov oynasi uchun kalit yaratadi (`PaymentRequestKey`, markaz + kalit noyob): takror yuborish yangi to'lov yozmaydi, birinchisining natijasini qaytaradi (parallel so'rovlar ham). Bundan tashqari 10 daqiqa ichida shu o'quvchiga shu oy uchun bir xil jami summali to'lov bo'lsa `409 duplicateWarning` va "Baribir saqlash" (o'sha kalit bilan).
- **Cheklar paneli:** "Qaytarish cheki" va "Bekor qilingan" nishonlari, bo'lingan to'lov usullari ("Naqd + Uzum + Humo kartasi").
- **Hisobot:** "Boshqa kirimlar" (o'qish bo'lmagan maqsadlar), qaytarish kassada qaytarilgan sanada, maxsus usul nomi bo'yicha alohida qator.
- `GET /api/finance/students?q=` (to'lov oynasi qidiruvi, `finance: ko'rish`).

**O'zgargan (orqaga moslik):**
- `POST /api/finance` `type: "payment"`: yangi `lines[]`, `idempotencyKey`, `confirmDuplicate`, `discountReason`. Eski shakl (`amount` + `method`, `lines`siz) ishlayveradi. **Chegirma uchun sabab majburiy** (kamida 3 belgi).
- `POST /api/finance` `type: "voidPayment"` yangi (ruxsat `finance: arxivlash`). `DELETE /api/finance?type=payment` endi 400 (to'lov o'chirilmaydi); xarajatni o'chirish o'zgarmagan.
- `PATCH /api/finance` `type: "payment"` faqat `notes` ni o'zgartiradi; summa, chegirma, usul, oy yoki o'quvchi o'zgarsa 400, bekor qilingan to'lov 409.
- `POST /api/students/{id}/billing` `action: "refundPayment"`: **sabab majburiy**; javobda `receipt` (qaytarish cheki).
- `GET /api/finance` endi `students` qaytarmaydi (qidiruv alohida route); `summary` kalitlari o'zgarmagan. Dashboardning 6 oylik grafigi endi qaytarishlar ayirilgan (sof).
- Excel eksport (moliya): ikkita qo'shimcha oxirgi ustun "Usul nomi" va "Maqsad"; mavjud ustunlar joyida.
- `GET /api/receipts`: `kind` (`PAYMENT` / `REFUND`), `methods`, `voided`. Dashboard "so'nggi to'lovlar" maxsus usul nomini ko'rsatadi.
- Hisobot: `Accrual.otherIncome` qo'shildi; `orphan-receipts` tekshiruvi qaytarish cheklarini hisobga olmaydi.

**Ma'lumotlar bazasi (faqat qo'shimcha, `--accept-data-loss` kerak emas):**
- `PaymentMethod` enum'iga `UZUM`, `OTHER`; yangi enum `PaymentPurpose`.
- `payments`: yangi ustunlar `purpose` (standart `TUITION`), `method_label`, `discount_reason`, `group_id`, `batch_id`, `batch_seq` (standart 0), `created_by_id`, `voided_at`, `voided_by_id`, `void_reason`; indeks `batch_id`.
- Yangi jadvallar: `payment_refunds` (UNIQUE `(center_id, idempotency_key)`) va `payment_request_keys` (UNIQUE `(center_id, key)`). `receipts.refund_id` (+ indeks, noyob emas).
- Mavjud jadvalga unique cheklov qo'shilmagan: `prisma db push` buni `--accept-data-loss`siz rad etadi (kodda sinab ko'rilgan). Eski qatorlar o'zgarmaydi: eski to'lovlar `purpose = TUITION`.

**Yangi fayllar:** `src/lib/{payment-methods,payment-rules}.ts` (+ testlar) va `payment-guard.test.ts`, `src/lib/payment-service.ts`, `src/app/api/finance/students/route.ts`, `src/components/{PaymentModal,PaymentActionModals}.tsx`, `scripts/integration/phase2-payments.mjs`.
**Asosiy o'zgargan fayllar:** `prisma/schema.prisma`, `src/app/api/finance/route.ts`, `src/app/api/students/[id]/billing/route.ts`, `src/app/api/receipts/route.ts`, `src/lib/{receipts,receipt-core,receipt-print,billing-service,notify,messages,finance-report,finance-report-service,ai,social-tools,telegram-bot}.ts`, `src/components/{FinanceManager,StudentProfile,ReceiptsPanel,FinanceReport}.tsx`, `src/components/dashboards/FinanceDashboard.tsx`, `src/app/dashboard/page.tsx`, `src/app/api/{excel/export,kpi,platform/centers}/route.ts`.

**Tekshiruv (izolyatsiyalangan bazada):** 340/340 birlik testi, `tsc`, `eslint`, `npm run build` (`prisma generate && prisma db push && next build`), 156/156 HTTP integratsiya (parallellik, tenant, ruxsat, hisobot, Excel), 91/91 Phase 1 regressiya, 40/40 brauzer tekshiruvi. Tafsilot: `EXXO_TEST_RESULTS.md`.

**Qoldirilgan:** to'lov sanasini (`paidAt`) qo'lda tanlash, o'quvchi rasmi to'lov oynasida, chek oldindan ko'rish va chekda "keyingi balans", xarajat va oylik formalaridagi pul maydoni (Phase 19 UI), to'lovni boshqa o'quvchiga ko'chirish (hozircha: bekor qilish va qayta kiritish). Guruhga belgi faqat hisobot uchun (balans bitta umumiy hovuz).

**Qaytarish (rollback):** 1) Tez yo'l: Vercel'da oldingi muvaffaqiyatli deploy'ga qaytish (qayta build qilinmaydi, `db push` ishlamaydi). 2) Eski kod yangi ustun va jadvallarga e'tibor bermaydi, LEKIN bazada `payments.method` yoki `payment_refunds.method` `UZUM`/`OTHER` bo'lgan qator bo'lsa, eski Prisma mijozi uni o'qiganda xato beradi. Avval: `UPDATE payments SET method='TRANSFER', method_label=COALESCE(method_label,'Uzum') WHERE method IN ('UZUM','OTHER');` va xuddi shunday `payment_refunds` uchun. 3) Eski commit'ni qayta build qilish (`prisma db push`) yangi ustun/jadvallarni tashlashga urinadi va ma'lumot bor bo'lsa rad etadi (build to'xtaydi, ma'lumot saqlanadi): avval qo'lda sxemani qaytaring yoki oldingi deploy'ni tiklang. Production'ga chiqarishdan oldin baza zaxira nusxasini oling.

## Phase 1 — Moliyaviy to'g'rilik: narx manbasi, narx xavfsizligi, hisobot (2026-12-18)

**Muammo.** 260 000 so'mlik kurs uchun guruhda `Group.price = 260` jim qabul qilinar va guruh o'quvchilariga oyiga 260 so'm hisoblanardi (F-02). Narx manbasi ko'rinmasdi, pul maydonlarida ming ajratgich yo'q, narx tarixi yo'q, kassa va foyda aralash edi (F-07).

**Yangi:**
- Narx xavfsizligi: 0 so'm, 1000 dan kam ("ming xatosi") va 10 barobar farqli narx tasdiqsiz saqlanmaydi (server `409 needsConfirm`, interfeysda "Narxni tasdiqlang" / "Baribir saqlash"). Guruh, kurs va o'quvchining shaxsiy narx/chegirmasi uchun. Mavjud narxlar o'zgartirilmaydi.
- Narx manbasi nishonlari (Kurs / Guruh / Shaxsiy narx) guruh kartasida va o'quvchi profilida; guruh formasida kursdan meros narx izohi.
- Narx tarixi: kurs va guruh narxi o'zgarishi (oldingi, yangi, kuchga kirgan sana, kim, sabab), "Narx tarixi" oynasi, `GET /api/price-history`.
- Pul maydoni `MoneyInput`: yozish paytida "260 000", kursor joyi saqlanadi (kurs, guruh, shaxsiy narx).
- Moliya → "Hisobot": pul oqimi (kassa) va hisoblangan foyda alohida, ularni bog'lovchi ko'prik, joriy qarz, 8 ta reconciliation tekshiruvi, shubhali narxlar ro'yxati. `GET /api/finance/report?month=YYYY-MM`.
- Hujjatlar: `EXXO_FINANCE_RULES.md` §3a, §6, §7 kengaytirildi.

**O'zgargan:**
- `POST /api/groups`, `PATCH /api/groups/{id}`, `POST` va `PATCH /api/courses`, `POST /api/students/{id}/billing` (`setPrice`): shubhali narxda 409 qaytaradi. Boshqa mijoz bu API'ni to'g'ridan-to'g'ri chaqirsa, `confirmPriceWarning: true` yuborishi kerak. Qolgan javoblar o'zgarmagan.
- Kurs va guruh yaratish/o'zgartirish va narx tarixi yozuvi bitta tranzaksiyada.
- `PATCH /api/groups/{id}` qisman tanani qabul qiladi (faqat berilgan maydonlar o'zgaradi).
- `Modal` `document.body` ga portal orqali chiziladi: avval sahifa o'ramidagi `transform` tufayli oyna ko'rinish oynasiga emas, o'ramga bog'lanib uzun sahifada ko'rinmay qolishi mumkin edi (F-17).
- Mijozdagi takroriy narx hisobi olib tashlandi: interfeys serverdagi `resolvePricing` bilan bir xil sof modulni (`pricing-rules.ts`) ishlatadi (F-11). SMS va chek `money-input.formatMoney` dan foydalanadi (yagona format).

**Ma'lumotlar bazasi (faqat qo'shimcha):** yangi jadval `price_changes` (+ indekslar, `Center` bilan aloqa). Mavjud jadval/ustun/cheklovlar o'zgarmadi, `--accept-data-loss` kerak emas.

**Yangi fayllar:** `src/lib/{money-input,pricing-rules,finance-report}.ts` (+ testlar), `src/lib/{price-guard,price-history,finance-report-service}.ts`, `src/app/api/{price-history,finance/report}/route.ts`, `src/components/{PriceHistoryModal,FinanceReport,PriceConfirmDialog}.tsx`, `src/components/ui/MoneyInput.tsx`, `scripts/integration/phase1-pricing-report.mjs`.

**Tekshiruv:** 295/295 birlik testi, `tsc`, `eslint`, `next build`, 91/91 HTTP integratsiya, 38/38 brauzer tekshiruvi (izolyatsiyalangan bazada). Tafsilot: `EXXO_TEST_RESULTS.md`.

**Qoldirilgan:** to'lov, xarajat va oylik formalaridagi pul maydonlari (Phase 2 va keyingilar); ko'rinadigan "LXCRM" matnlarini almashtirish (Phase 19, F-16); production'da 260/260 000 sababini tasdiqlash (REQUIRES VERIFICATION).

**Qaytarish:** commit'ni `git revert` qiling. `price_changes` jadvali bo'sh qolaveradi va eski kodga halaqit bermaydi.

## Phase 0 — Audit (2026-12-18)

- Qo'shildi: `docs/EXXO_UPGRADE_AUDIT.md`, `EXXO_UPGRADE_PLAN.md`, `EXXO_FINANCE_RULES.md`, `EXXO_TEST_RESULTS.md`, `EXXO_CHANGELOG.md`.
- Kod o'zgarmadi. Bazaviy tekshiruv: 214/214 test, `tsc`, `eslint`, `next build` (izolyatsiyalangan bazada) muvaffaqiyatli.
- Topilgan xatolar F-01…F-15 (auditda), Phase 1–2 da tuzatiladi.
