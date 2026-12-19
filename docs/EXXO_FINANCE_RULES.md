# EXXO CRM — moliya qoidalari

Bu hujjat mavjud, ishlayotgan moliya modelini (kodga ko'ra) va yangi bosqichlarda saqlanishi shart bo'lgan invariantlarni belgilaydi.
Manba kod: `src/lib/billing.ts` (sof), `src/lib/billing-service.ts` (DB), `src/app/api/finance/route.ts`.

## 1. Asosiy invariantlar

1. Pul — butun so'm (`Int`). Kasr yo'q; yaxlitlash `round1000` (eng yaqin 1000).
2. Biznes sanasi — `Asia/Tashkent` (UTC+5). Oy `YYYY-MM`, kun `YYYY-MM-DD`.
3. Tarixiy moliyaviy yozuv jimgina o'zgartirilmaydi va o'chirilmaydi. Tuzatish — yangi yozuv (bekor qilish, qaytarish, teskari yozuv).
4. Moliyaviy amal tranzaksiyada; takror hisob/to'lovdan himoya (UNIQUE kalit yoki idempotentlik kaliti).
5. Hech qachon mijoz yuborgan `centerId` ishlatilmaydi.

## 2. Balans formulasi

```
balans = Σ to'lov kreditlari − Σ faol hisoblar + Σ hisobdan qaytarishlar
to'lov krediti = amount + discount − refundedAmount     (faqat hisoblash boshlanishidan keyingilar)
manfiy balans = qarzdor
```

- To'lov kreditiga **chegirma ham kiradi** (chegirma qarzni yopadi, lekin pul kirimi emas).
- Balansga faqat **bekor qilinmagan** (`voidedAt` bo'sh) va **maqsadi o'qish to'lovi** (`purpose = TUITION`; eski yozuvlar ham shunday) to'lovlar kiradi. Ro'yxatdan o'tish, kitob, imtihon va boshqa maqsadli to'lovlar kirim hisoblanadi, lekin o'qish qarzini yopmaydi (§5a).
- `Center.billingStartedAt` dan oldingi to'lovlar (`paidAt` ham, `forMonth` ham eski) balansga hisoblanmaydi (`paymentCounts`).
- Bekor qilingan hisob (`status = CANCELLED`) balansdan chiqadi; hisob o'chirilmaydi.

## 3. Narx ustuvorligi

`StudentPrice` (shaxsiy, amal qilish oralig'ida) > `Group.price` (guruhda qayta belgilangan) > `Course` narxi.

| Narx turi | Kurs maydoni | Guruhda qayta belgilash |
| --- | --- | --- |
| MONTHLY | `monthlyFee` | `Group.price` |
| PER_LESSON | `lessonPrice` | `Group.price` |
| PACKAGE | `packagePrice` + `packageLessons` | `Group.price` + `Group.packageLessons` |

- `Group.pricingType` bo'sh bo'lsa, kurs turi ishlatiladi.
- **Narx manbasi** (`COURSE` / `GROUP` / `PERSONAL`) har bir hisobda `Charge.priceSource` bilan saqlanadi va keyin o'zgarmaydi.
- Narx o'zgarishi faqat **keyingi** hisoblarga ta'sir qiladi; mavjud `Charge` surati (`unitPrice`, `unitCount`, `amount`) o'zgarmaydi.
- Guruh narxi kurs narxidan keskin farq qilsa (ayniqsa 1000 marta kichik), tizim **ogohlantiradi**, lekin narxni o'zi o'zgartirmaydi.

### 3a. Narx xavfsizligi va tarixi (Phase 1)

Manba kod: `src/lib/pricing-rules.ts` (sof, testlangan), `src/lib/price-guard.ts`, `src/lib/price-history.ts`.
Forma va server **bir xil funksiyalarni** chaqiradi (`checkPrice`, `groupPriceWarnings`, `coursePriceWarnings`, `personalPriceWarning`).

**Tekshiruv qoidasi** (`checkPrice`; `base` = solishtiriladigan narx):

| Holat | Natija |
| --- | --- |
| narx = 0 | tasdiq kerak (guruh jim tekin bo'lmasin; avtomatik hisob `amount <= 0` ni o'tkazib yuboradi) |
| 0 < narx < 1000 | tasdiq kerak ("ming xatosi": 260 ← 260 000). Xabarda taxminiy qiymat (×1000) ko'rsatiladi |
| `base ≥ 1000` va narx ≥ 1000 va nisbat ≥ 2 yoki ≤ 0,5 | ogohlantirish (saqlashni to'smaydi) |
| xuddi shunda, nisbat ≥ 10 yoki ≤ 0,1 | tasdiq kerak |

- `base` o'zi 1000 dan kam (allaqachon xato kiritilgan) bo'lsa, u bilan solishtirilmaydi: 260 ni 260 000 ga **to'g'rilash** tasdiq so'ramaydi.
- Kursda: faqat tanlangan narx turiga tegishli maydon tekshiriladi, tahrirda oldingi narx bilan solishtiriladi; narx o'zgarmasa qayta so'ralmaydi.
- Guruhda: `base` = kurs narxi (shu narx turi uchun); guruh narxi bo'sh bo'lsa (meros) tekshirilmaydi.
- O'quvchining shaxsiy narxi: qat'iy narx guruh qoidasi bilan bir xil, `base` = guruhning **chegirmasiz** amaldagi narxi. Chegirma (foiz yoki summa): natija narx 0 bo'lsa yoki asl narxning 10% iga tushsa (chegirma 90% dan ko'p) tasdiq kerak; oddiy chegirma ogohlantirilmaydi. Foiz 100 dan oshsa 400 (eski qoida).

**Tasdiq oqimi.** Server tasdiq talab qiladigan narxda saqlamaydi va `409 { error, needsConfirm: true, priceWarnings }` qaytaradi. Interfeys "Baribir saqlash" bosilganda shu so'rovni `confirmPriceWarning: true` bilan qayta yuboradi (faqat mantiqiy `true` qabul qilinadi). Bu tasodifiy xatodan himoya, xavfsizlik chegarasi emas: ruxsat (`can`) va markaz (`centerId`) tekshiruvlari alohida va har doim bajariladi.
Qamrov: `POST /api/groups`, `PATCH /api/groups/{id}`, `POST` va `PATCH /api/courses`, `POST /api/students/{id}/billing` (`action: setPrice`). Bu API'ni to'g'ridan-to'g'ri chaqiradigan boshqa mijoz (skript, integratsiya) shubhali narxda 409 oladi va `confirmPriceWarning: true` yuborishi kerak.

**Narx tarixi** (`PriceChange`, jadval `price_changes`, faqat qo'shimcha): obyekt turi (`COURSE` / `GROUP`), obyekt, maydon, oldingi va yangi qiymat, kuchga kirgan sana (`effectiveFrom`, Toshkent sanasi), sabab, kim (ID va ism nusxasi). Yaratishda "bo'sh → narx", o'zgarishda "eski → yangi", o'zgarmagan narx uchun yozuv yo'q. Yozuv va o'zgarish bitta tranzaksiyada. Shaxsiy narx tarixi: `StudentPrice` qatorlari (yangi qator qo'shiladi) va `AuditLog`; `removePrice` qatorni o'chiradi, lekin oldingi hisoblar (`Charge` surati) o'zgarmaydi.

**Mavjud narxlar avtomatik o'zgartirilmaydi.** Shubhali (masalan 260 so'mlik) guruhlar faqat hisobotdagi "Shubhali narxlar" ro'yxatida ko'rsatiladi; to'g'rilashni foydalanuvchi qo'lda qiladi (sabab bilan, tarixga yoziladi).

## 4. Hisoblash turlari

| Tur | Kalit (`Charge.uniqueKey`) | Qoida |
| --- | --- | --- |
| Oylik | `M:<enrollmentId>:<YYYY-MM>` | Oy o'rtasida qo'shilsa proporsional: `narx × qolgan dars kunlari ÷ oydagi dars kunlari`, 1000 ga yaxlitlanadi |
| Darsbay | `L:<studentId>:<groupId>:<sana>` | Keldi/Kechikdi, markaz sozlamasiga ko'ra Kelmadi ham |
| Paket | `P:<enrollmentId>:<n>` | Ishlatilgan darslar paket hajmiga yetganda keyingi paket |
| Qo'lda | — | Aynan shu summa+izoh bugun takrorlansa rad etiladi |
| Eski qarz (`OPENING`) | — | Guruhsiz; o'qituvchi ish haqi tushumiga kirmaydi |

Avtomatik hisoblash faqat `BILLING_AUTO_CHARGE=1` da; qo'lda "Muddati kelganlarni hisoblash" doim ishlaydi. Ikki marta ishga tushirish ikki marta hisoblamaydi (`uniqueKey` UNIQUE).

## 5. Qaytarishlar

- **Hisobdan qaytarish** (`ChargeRefund`): muzlatish yoki guruhdan chiqish. "Reconcile" usuli: kerakli jami hisoblanadi, farqi yangi yozuv sifatida qo'shiladi (manfiy yozuv = oldingi qaytarishni bekor qilish). Qator `FOR UPDATE` bilan qulflanadi.
- **To'lovni qaytarish**: pul talabaga qaytariladi. Phase 2 dan har bir qaytarish alohida `PaymentRefund` yozuvi va alohida chek; `Payment.refundedAmount` yig'indi sifatida saqlanadi, shu sababli balans formulasi o'zgarmaydi. Batafsil: §5a.

### 5a. To'lovlar: usul, maqsad, bo'lib to'lash, takrordan himoya, qaytarish, bekor qilish (Phase 2)

Manba kod: `src/lib/payment-methods.ts` (katalog), `src/lib/payment-rules.ts` (sof qoidalar, testlangan), `src/lib/payment-service.ts` (DB va tranzaksiyalar), `src/lib/receipts.ts` (cheklar). To'lov oynasi va server bir xil qoidalarni chaqiradi (`normalizeLines`, `discountReasonFor`, `checkRefund`, `cleanReason`).

**Usul va maqsad.** Usullar: `CASH`, `CARD`, `UZUM`, `PAYME`, `CLICK`, `TRANSFER`, `OTHER` ("Boshqa": nom majburiy, `methodLabel`; hisobotda shu nom bilan alohida qator). Maqsadlar: `TUITION` (o'qish), `REGISTRATION`, `BOOKS`, `EXAM`, `OTHER`. Noma'lum usul yoki maqsad 400 (jimgina naqdga aylantirilmaydi). **Faqat `TUITION` o'quvchi balansini oshiradi**; qolganlari kirim (kassa, hisobotda "Boshqa kirimlar"), lekin o'qish qarzini yopmaydi.

**Bo'lib to'lash (split).** Bir amalda 1…6 qator (`MAX_SPLIT_LINES`). Har qator o'z summasi, usuli, maqsadi va (ixtiyoriy) guruhi bilan alohida `Payment` yozuvi; hammasi bitta `batchId` va `batchSeq` (0 = birinchi qator) bilan, bitta tranzaksiyada. Bitta umumiy chek (birinchi qatorga ulanadi) va bitta bildirishnoma. Bekor qilish butun `batchId` ga tegadi. **Chegirma** faqat birinchi `TUITION` qatoriga yoziladi (o'qish qatori bo'lmasa chegirma berib bo'lmaydi) va **sababi majburiy** (kamida 3 belgi, `discountReason`).

**Guruhga belgi.** `groupId` faqat hisobot uchun belgi (o'quvchi shu markaz guruhining a'zosi bo'lishi shart). Balans bitta umumiy hovuz bo'lib qoladi: to'lov aniq hisobga bog'lanmaydi (tarixiy to'lovlar ham shunday saqlanadi).

**Takrordan himoya** (ikki qatlam):
1. *Idempotentlik kaliti.* To'lov oynasi ochilganda brauzer kalit yaratadi (`^[A-Za-z0-9_-]{8,64}$`). `PaymentRequestKey` (markaz + kalit UNIQUE) tufayli bir xil kalitli ikkinchi, hatto parallel so'rov yangi to'lov yozmaydi: birinchisining natijasi qaytariladi (`replay: true`). Kalitni band qilgan so'rov yutadi, boshqalari uning natijasini oladi.
2. *Yumshoq ogohlantirish.* 10 daqiqa ichida shu o'quvchiga shu oy uchun bekor qilinmagan, bir xil jami summali to'lov bo'lsa (bo'lingan to'lov bitta amal sifatida jamlanadi; usul va maqsad solishtirilmaydi) server `409 { duplicateWarning: true }` qaytaradi; interfeys tasdiq so'raydi va **shu kalit bilan** `confirmDuplicate: true` yuboradi. Bu tasodifiy xatodan himoya, xavfsizlik chegarasi emas.

**Qaytarish** (`POST /api/students/{id}/billing`, `action: "refundPayment"`; ruxsat `finance: arxivlash`). Har biri alohida `PaymentRefund` (summa, usul, sabab, kim, vaqt, kalit). Sabab majburiy (≥ 3 belgi). Summa qolgan qismdan (`amount − refundedAmount`) oshmaydi (400); to'liq qaytarilgan yoki bekor qilingan to'lov 409. **Atomik:** yozuv va `Payment.refundedAmount` bitta tranzaksiyada, ortishi shartli `UPDATE` bilan (`refunded_amount + x ≤ amount`), shuning uchun parallel qaytarishlar summadan oshmaydi. Har bir qaytarishga alohida **"Qaytarish cheki"** beriladi (raqam to'lov cheklari bilan bitta ketma-ketlikda, `Receipt.refundId`; raqam `pg_advisory_xact_lock` bilan beriladi). Asl to'lov va uning cheki o'zgarmaydi. O'qish to'lovi qaytarilsa summa balansdan ayiriladi; boshqa maqsadlarda faqat kassa chiqimi.

**Bekor qilish (void)** (`POST /api/finance`, `type: "voidPayment"`, `id`, `reason`; ruxsat `finance: arxivlash`). Qattiq o'chirish yo'q: `DELETE /api/finance?type=payment` 400. Yozuv saqlanadi (`voidedAt`, `voidedById`, `voidReason`); bekor qilingan to'lov kassa, hisobot, balans va jami summalarga kirmaydi, ro'yxatlarda "Bekor qilingan" nishoni bilan va cheki bilan ko'rinadi. Sabab majburiy. Qaytarilgan to'lov bekor qilinmaydi (409): pul qaytgan bo'lsa qaytarish yozuvi bor. Qayta bekor qilish 409.

**Tahrirlash.** `PATCH` faqat `notes` ni o'zgartiradi; summa, chegirma, usul, oy yoki o'quvchi o'zgarsa 400 (chek nusxasi bilan to'lov farq qilib qolmasin). Xato bo'lsa: to'lov bekor qilinadi va qayta kiritiladi.

**Kim kiritdi.** `Payment.createdById` (kassir); qaytarishda `PaymentRefund.createdById`, bekor qilishda `voidedById`. Vaqt: `paidAt` (hozir; qo'lda sana tanlash hali yo'q).

**Cheklar.** Chek tranzaksiyadan keyin yaratiladi; yaratilmay qolsa chop etish paytida avtomatik yaratiladi (`ensureReceipt` / `ensureRefundReceipt`, takror chaqirish xavfsiz).

**Ruxsatlar.** Yaratish `finance: yaratish`; qaytarish va bekor qilish `finance: arxivlash`; qidiruv va cheklar `finance: ko'rish`; izoh tahriri `finance: tahrirlash`. O'qituvchi va marketolog uchun 403. Markaz doim sessiyadan: boshqa markaz o'quvchisi, guruhi, to'lovi yoki cheki 400/404.

**Orqaga moslik.** Eski shakldagi so'rov (`amount` + `method`, `lines`siz) ishlaydi va bitta qatorli to'lovga aylanadi. Eski to'lovlar `purpose = TUITION`, `batch_seq = 0` qiymatini oladi (ustun standart qiymati).

**Qaytarish (rollback) ogohlantirishi.** Eski kod yangi ustun va jadvallarga e'tibor bermaydi, lekin `payments.method` yoki `payment_refunds.method` da `UZUM`/`OTHER` bo'lgan qatorni eski Prisma mijozi o'qiy olmaydi. Eski kodga qaytishdan oldin:
```sql
UPDATE payments SET method = 'TRANSFER', method_label = COALESCE(method_label, 'Uzum') WHERE method IN ('UZUM','OTHER');
UPDATE payment_refunds SET method = 'TRANSFER', method_label = COALESCE(method_label, 'Uzum') WHERE method IN ('UZUM','OTHER');
```
(ma'no yo'qoladi: "Uzum"/maxsus usul o'rniga `TRANSFER`, nom `method_label` da qoladi). Eski commit'ni qayta build qilish (`prisma db push`) yangi ustun va jadvallarni tashlashga urinadi va ma'lumot bo'lsa rad etadi, shuning uchun tez qaytarishda Vercel'ning oldingi deploy'iga qaytish ishlatiladi (qayta build yo'q).

### 5b. A'zolikni davom ettirish va o'quvchi amallari (Phase 3)

**Davom ettirish (`resumeFreeze`).** `POST /api/students/{id}/billing`, `action: "resumeFreeze"`, `freezeId`, `date?` (standart bugun; ruxsat `finance: tahrirlash`). Muzlatish `date` dan oldingi kunda tugaydi (`toDate = date − 1`), o'tgan muzlatilgan kunlar muzlatilgan holda qoladi. `date <= fromDate` bo'lsa muzlatish butunlay bekor qilinadi (`cancelFreeze` bilan bir xil natija). `date > toDate` bo'lsa 409 (allaqachon tugagan), bekor qilingan muzlatish 404. Hisoblar mavjud deklarativ `reconcileCharge` bilan qayta hisoblanadi: joriy faol muzlatishlardan kerakli qaytarish chiqariladi va faqat farq yoziladi (idempotent), shuning uchun muzlatish yaratib bekor qilsangiz balans avvalgi holatiga teng bo'ladi (integratsiya testida tekshirilgan). Tarix qayta yozilmaydi: tuzatishlar yangi `ChargeRefund` yozuvlari.

**Filialga ko'chirish moliyaviy tarixni o'zgartirmaydi.** O'quvchining asosiy filiali o'zgaradi; guruh a'zoligi, hisoblar va to'lovlar o'z filialini saqlaydi. Boshqa filial guruhlarida bo'lsa 409 `needsConfirm` va tasdiq so'raladi.

**Arxivlash moliyaviy yozuvlarni o'chirmaydi.** Guruhlardan chiqarish mavjud `leaveGroup` orqali (hisoblar to'g'rilanadi), to'lovlar va hisoblar tarixi saqlanadi, balans ko'rinishda qoladi. Arxivdagi o'quvchi guruhga qo'shilmaydi (409), avval tiklash kerak.

**Qidiruv.** `searchPaymentStudents`: telefon bo'yicha qidiruv faqat so'rovda kamida 3 ta raqam bo'lsa yoki so'rov butunlay raqamdan iborat bo'lsa ishlaydi (ismdagi bitta raqam telefon raqamlariga tasodifan mos kelmasin).

### 5c. Guruh jadvali, bitirish va hisoblash (Phase 4)

- Hisoblash dars kunlarini `Group.daysOfWeek` (hosila xulosa) dan oladi; yangi `scheduleJson` o'zgarganda xulosa avtomatik yangilanadi, shuning uchun hisoblash mantig'i o'zgarmagan.
- **Bitirilgan guruh** (`academicStatus = GRADUATED`) `isActive = false` bo'ladi: yangi hisob-kitob yozilmaydi. Mavjud hisoblar, to'lovlar va balans o'zgarmaydi; o'quvchilar guruhda qoladi (tarix saqlanadi). Qayta faollashtirish hisoblashni yana yoqadi.
- Dars istisnolari (bekor, ko'chirish, bayram) hisoblashga ta'sir qilmaydi: hisob-kitob kalendar oy/dars soni qoidalari bilan, istisnolar faqat jadval va to'qnashuvlar uchun.
- Guruhga qo'shish va ko'chirishdagi yangi tekshiruvlar (sig'im, yakunlangan guruh, o'quvchi to'qnashuvi) hisob-kitobdan oldin ishlaydi va rad etilsa hech qanday moliyaviy yozuv yaratilmaydi.

### 5d. Hisoblash davrlari, siyosat va fon ishlari (Phase 5)

- **Davr turlari** (`billing-cycles.ts`): `MONTH` (kalendar oy, standart: eski mantiq o'zgarmagan), `MULTI_MONTH` (1–24 oy), `QUARTER` (3 oy), `YEAR` (12 oy), `DAYS_30`, `CUSTOM_DAYS` (1–366 kun). Davr kursda yoki guruhda belgilanadi; guruhdagisi kursnikini bosadi; bo'sh = meros (kursda: kalendar oy). **Narx — bitta hisoblash davri uchun** (chorak tanlansa, kurs narxi 3 oy uchun). Davrlar faqat oylik narxli (`MONTHLY`) kurslar uchun; darsbay va paket turlari o'z qoidalari bilan ishlaydi.
- **Oynalar:** davr o'quvchining guruhga qo'shilgan kunidan boshlanadi (`joinedAt`), keyingisi oldingisining ertasidan. Oylik davrlarda ixtiyoriy **hisoblash kuni** (1–28) berilsa, qo'shilgan kundan birinchi hisoblash kunigacha qisqa "birinchi davr" (stub) hosil bo'ladi, keyin oynalar hisoblash kunidan boshlanadi.
- **Birinchi (to'liq bo'lmagan) davr** — markaz siyosati `firstPeriod`: `PRORATE` (dars kunlariga mutanosib, 1000 so'mga yaxlitlanadi — standart, avvalgi xatti-harakat), `FULL` (to'liq narx), `FREE` (hisoblanmaydi). Kalendar oyning birinchi qisman oyiga ham shu qoida qo'llanadi.
- **Bayram qoidasi** `holidayRule`: `BILL` (standart) — bayram kuni ham dars kuni; `SKIP` — bayram kunlari dars kunlaridan chiqariladi (mutanosib hisob va muzlatish/chiqish qaytarishida).
- **Uzrli kelmaslik:** `Attendance.excused` (faqat "Kelmadi" holatida). Siyosat `excusedBilled = false` (standart): uzrli kelmagan dars darsbay/paketda hisoblanmaydi va paket darsi sifatida sarflanmaydi (markaz "kelmaganlar ham hisoblansin" ni yoqqan bo'lsa ham). `true` bo'lsa uzrsiz kelmaslik kabi.
- **Imtiyozli kunlar** `graceDays` (0–60): to'lov muddati = davr boshi + imtiyozli kunlar. Phase 6 dan boshlab qarz yoshida ham hisobga olinadi (§5e); balans formulasi o'zgarmagan.
- **Siyosat o'zgarsa:** yangi qiymat faqat keyin yoziladigan hisoblarga (va keyingi muzlatish/chiqish qaytarishlarini qayta hisoblashga) ta'sir qiladi; yozilgan hisoblar o'zgarmaydi. O'zgarish jurnalga yoziladi.
- **Hisob turi `PERIOD`:** `period` = oyna boshi (YYYY-MM-DD), `uniqueKey = C:<enrollmentId>:<boshlanish>`; qaytarish (muzlatish, guruhdan chiqish) `MONTHLY` bilan bir xil qoidalar bilan ishlaydi. Orqaga qarab ko'pi bilan 62 kunlik davrlar yoziladi.
- **Ikki marta hisoblamaslik (davr turini almashtirganda):** yangi davr oynasi mavjud FAOL `MONTHLY`/`PERIOD` hisob bilan kesishsa, o'sha oyna/oy yozilmaydi. Natijada almashtirish chegarasida kichik hisoblanmagan oraliq qolishi mumkin (qo'lda hisob qo'shish mumkin), lekin hech qachon ikki marta hisoblanmaydi.
- **Oldindan ko'rish** (`GET /api/finance/charges/preview`, `finance create`): `runDueCharges` bilan bitta kod yo'li, `dryRun` rejimida; bazaga hech narsa yozilmaydi (hatto "hisoblash boshlangan" belgisi ham). Qaytaradi: soni, jami, tur bo'yicha, qatorlar (o'quvchi, guruh, davr, summa, to'lov muddati; ko'pi bilan 500). Interfeysda "Muddati kelganlarni hisoblash" avval shu oynani ochadi.
- **Ishonchlilik:** (1) idempotent — `uniqueKey` unikal + P2002 qayta urinish; parallel ishga tushirishlar takroriy hisob yaratmaydi; (2) tranzaksiyali — hisob va uning boshlang'ich muzlatish qaytarishi bitta tranzaksiyada; (3) auditlanadigan — qo'lda ishga tushirish jurnalga yoziladi, har hisobda manba va muallif; (4) xavfsiz qayta urinish — a'zolik bo'yicha xatolar sanaladi (yutilmaydi), qayta ishga tushirish faqat yetishmaganini yozadi.
- **Fon ishlari** (`job_runs`, `runJob`): ish nomi, boshlanish/tugash, davomiylik, holat (`RUNNING`/`SUCCESS`/`PARTIAL`/`FAILED`), qayta ishlangan va xato yozuvlar soni, xato tafsiloti (ko'pi bilan 20), ishga tushirgan (`CRON`/`MANUAL`/`RETRY`), `retryOfId`. Kunlik cron (`billing.charges`, `messages.auto`, `content.publish`) va qo'lda ishga tushirish yoziladi. Qayta urinish: hisoblash va avtomatik xabarlar uchun (idempotent bo'lgani uchun xavfsiz), faqat `FAILED`/`PARTIAL` ishlarda, markaz doirasida, tegishli huquq bilan (`finance create` / `messages create`). Yozuvlar faqat qo'shiladi.
- **Avtomatik hisoblash** (cron, guruhga qo'shilish, davomat) avvalgidek faqat `BILLING_AUTO_CHARGE=1` bo'lganda; qo'lda tugma har doim ishlaydi.

### 5e. Qarzdorlar CRM: qarz yoshi, bog'lanish tarixi, eslatmalar (Phase 6)

- **Balans va qarz o'zgarmagan:** qarz = −balans (§2). CRM balansni, hisoblarni va to'lovlarni **hech qachon** o'zgartirmaydi: bog'lanish, mas'ul, va'da va eslatma faqat `debtor_notes`, `debtor_contacts` va `message_logs` ga yozadi. Qisman to'lov yoki "hal qilindi" holatni avtomatik o'zgartirmaydi (faqat "qisman to'langan" belgisi ko'rinadi: bog'lanishdan keyin kelgan TUITION to'lovi bo'lsa).
- **Qarz yoshi:** qoldiq (−balans) FAOL hisoblarning **eng eskisidan boshlab** to'langan deb yopiladi (FIFO): to'lov avval eng eski hisobni yopadi, oxirgi hisobning bir qismi qolishi mumkin. Hisob qiymati = summa − qaytarishlar. Hisobning to'lov muddati = davr boshi (`periodStart`; bo'lmasa `period`, bo'lmasa yaratilgan sana) + `graceDays` (§5d). Qarz yoshi = eng eski to'lanmagan qismning muddatidan o'tgan kunlar; muddati kelmagan qism 0 kun ("Muddati kelmagan").
- **Oraliqlar:** 1–7, 8–15, 16–30, 31–60, 60 kundan ortiq (+ "muddati kelmagan"). Hisobotda har to'lanmagan qism **o'z yoshi** bo'yicha oraliqqa tushadi (bir o'quvchi bir necha oraliqda bo'lishi mumkin); o'quvchi ro'yxatida uning eng eski qismi bo'yicha. Oraliqlar yig'indisi jami qarzga teng. Qoldiq hisoblar yig'indisidan oshib ketsa (yig'ilmagan eski qarz), ortiqcha eng eski hisobga qo'shiladi.
- **Bog'lanish tarixi** (`debtor_contacts`) faqat qo'shiladi (tahrirlanmaydi, o'chirilmaydi): kanal (qo'ng'iroq, SMS, Telegram, tashrif, boshqa, eslatma), holat, izoh, va'da sanasi/summasi, keyingi sana, o'sha paytdagi qarz, muallif. Joriy holat `debtor_notes` da (har o'quvchiga bitta). Sana yuborilmasa avvalgisi saqlanadi; "Hal qilindi" va'da va keyingi sanani tozalaydi. Keyingi bog'lanish sanasi o'tmishda bo'lishi mumkin emas; "To'lashga va'da berdi" holati va'da sanasini talab qiladi. Mas'ul faqat shu markazning faol ADMIN/MANAGER/RECEPTION/ACCOUNTANT xodimi.
- **Buzilgan va'da:** holat `RESOLVED` emas, va'da sanasi o'tgan va qarz hali bor. **Bog'lanish vaqti kelgan:** keyingi sana bugun yoki o'tgan.
- **Ommaviy eslatma:** `POST /api/finance/debtors/remind` ikki bosqichli (`dryRun` hisob-kitob → `confirm` + `expectedCount`; son o'zgargan bo'lsa 409). Faqat haqiqiy qarzdorlarga; aloqa ma'lumoti (telefon/Telegram) yo'qlar o'tkazib yuboriladi. Huquq: qarzdorlarni tahrirlash VA xabar yuborish. **Takror himoyasi (ikki qatlam):** (1) "yaqinda yuborilgan" muddati (`cooldownDays`, 0–30, standart 3): shu muddatda DEBT xabari yaratilgan o'quvchi o'tkazib yuboriladi (avtomatik DEBT qoidasi bilan umumiy); (2) kun + o'quvchi + qabul qiluvchi + kanal bo'yicha takrorlanmas kalit (`dedupeKey`): cooldown 0 bo'lsa ham shu kuni ikkinchi xabar yaratilmaydi. Yuborish mavjud infratuzilma orqali (`deliverLogs`, SMS sinov rejimi saqlanadi). Natijada har o'quvchiga "eslatma" yozuvi bog'lanish tarixiga tushadi.
- **Cheklov:** takror kaliti kunlik bo'lgani uchun muvaffaqiyatsiz (`FAILED`) xabarni shu kuni qayta yuborib bo'lmaydi (cooldown ham FAILED ni hisobga olmaydi, lekin kalit bandligicha qoladi): ertasi kuni yoki qo'lda xabar yuboring.

## 6. Hisobotlar: kassa va hisoblangan foyda (Phase 1)

Ikkalasi alohida ko'rsatiladi va hech qachon aralashtirilmaydi.

**Kassa oqimi (cash flow)** — pul qachon kirdi/chiqdi:
```
kirim  = Σ Payment.amount        (paidAt shu oyda; bekor qilinmagan; barcha maqsadlar)
qaytarish = Σ PaymentRefund.amount (qaytarilgan sana shu oyda; eski yozuvsiz qaytarishlar `refundedAt` bilan)
chiqim = Σ Expense.amount        (spentAt shu oyda; ish haqi ham)
sof kassa = kirim − qaytarish − chiqim
```
Chegirma kassaga kirmaydi (pul emas). Kirim usullar bo'yicha ham bo'linadi; maxsus ("Boshqa") usul kiritilgan nomi bilan alohida qator bo'ladi.

**Hisoblangan daromad (accrual)** — qaysi davr uchun xizmat ko'rsatildi:
```
daromad = Σ faol Charge (net: − ChargeRefund), kind ≠ OPENING, davri shu oy
chegirma = Σ Payment.discount     (shu oy yozilgan)
boshqa kirimlar = Σ o'qish bo'lmagan maqsadli to'lovlar (to'langan oyda) − ularning qaytarishlari (qaytarilgan oyda)
xarajat  = Σ Expense (SALARY: salaryMonth bo'yicha; boshqalar: spentAt oyi bo'yicha)
hisoblangan foyda = daromad − chegirma + boshqa kirimlar − xarajat
```
Ro'yxatdan o'tish, kitob, imtihon kabi to'lovlar uchun hisob (`Charge`) yo'q, shuning uchun ular hisoblangan daromadda alohida "Boshqa kirimlar" qatori bo'lib, to'langan oyda daromad hisoblanadi (`Accrual.otherIncome`).
Eski qarz (`OPENING`) o'tgan davr qarzi bo'lgani uchun joriy oy daromadiga kirmaydi.

Mavjud `GET /api/finance` ning `summary.totalIncome/netProfit` (to'lovning `forMonth`i bo'yicha) o'zgarishsiz qoladi (orqaga moslik); yangi hisobotlar alohida maydonlarda beriladi va yorliqlari aniq bo'ladi.

**Ko'prik (bridge).** Ikkala ko'rsatkich nega farq qilishi hisobotda tenglik bilan ko'rsatiladi:
```
hisoblangan foyda − sof kassa = debitorlik o'zgarishi − xarajat vaqti farqi
debitorlik o'zgarishi = (daromad − chegirma + boshqa kirimlar) − (kirim − qaytarish)
xarajat vaqti farqi   = hisoblangan xarajat − kassa chiqimi
```
Tenglik buzilsa, hisobot FAIL beradi (dasturiy xato belgisi).

**Ikki marta hisoblamaslik** (integratsiya testida aniq summalar bilan tasdiqlangan):
- chegirma pul kirimi emas: kassada yo'q, hisob-kitobda daromadni kamaytiradi;
- bekor qilingan hisob (`CANCELLED`) va eski qarz (`OPENING`) daromadga kirmaydi (eski qarz alohida qator sifatida ko'rsatiladi);
- hisob boshlanishidan oldingi to'lov kassada ko'rinadi, balansga kirmaydi (alohida tekshiruvda sanaladi);
- oylik ish haqi hisoblangan xarajatda `salaryMonth` oyi bo'yicha, kassada to'langan kuni bo'yicha.

**Qaytarishlar haqida cheklov.** Phase 2 dan keyingi qaytarishlar `PaymentRefund` sifatida aniq sanasi bilan hisobga olinadi. Phase 2 dan oldingi qaytarishlar to'lov darajasida yig'indi sifatida va oxirgi qaytarish sanasi bilan saqlangan, shuning uchun bir to'lovdan bir necha oyda qaytarilgan bo'lsa, eski qismning kassadagi sanasi taxminiy qoladi (`refundEvents`: aniq yozuvlar + eski qoldiq).

Hisobot: `GET /api/finance/report?month=YYYY-MM` (ruxsat `finance: ko'rish`; noto'g'ri oy joriy Toshkent oyiga tushadi), interfeysda Moliya → "Hisobot". Faqat o'qiydi.

## 7. Reconciliation tekshiruvlari (Phase 1 hisobotida, sakkizta)

| ID | Jiddiylik | Tekshiradi |
| --- | --- | --- |
| `payments-over-refunded` | FAIL | har bir to'lov uchun `refundedAmount ≤ amount` |
| `charges-over-refunded` | FAIL | faol hisob uchun `Σ ChargeRefund` hisob summasidan oshmaydi va manfiy emas |
| `payments-nonpositive` | FAIL | to'lov summasi 0 dan katta |
| `payments-before-billing` | WARN | hisob boshlanishidan oldingi to'lovlar balansga kirmaydi (qarz sun'iy ortib ketmasligi uchun ko'rsatiladi) |
| `duplicate-payments` | WARN | tanlangan oyda bir kunda bir xil o'quvchi, summa va usulda bir necha to'lov (ortiqcha qismi summa sifatida) |
| `orphan-receipts` | WARN | to'lovi o'chirilgan cheklar (eski qattiq o'chirish, F-03). Qaytarish cheklari (`refund_id` bor) hisobga olinmaydi; endi to'lov o'chirilmaydi, bekor qilinadi |
| `price-anomalies` | WARN | shubhali kurs va guruh narxlari (§3a qoidasi bilan); ro'yxat hisobotda alohida |
| `bridge-balanced` | FAIL | kassa ↔ hisob-kitob ko'prigi tenglashadi |

Umumiy holat: birorta FAIL bo'lsa FAIL, aks holda birorta WARN bo'lsa WARN, aks holda OK.

Hisobotga kiritilmagan (keyingi bosqichlarga):
1. `Σ o'quvchi balanslari = Σ to'lov kreditlari − Σ faol hisoblar + Σ qaytarishlar` o'zaro tekshiruvi (hisobot faqat joriy qarz va oldindan to'lovni `getBalances` dan oladi; mustaqil qayta hisoblash bilan taqqoslanmaydi, REQUIRES VERIFICATION).
2. `uniqueKey` takrori tekshiruvi: DB UNIQUE cheklovi kafolatlagani uchun hisobotda ma'nosiz; parallel hisoblash testi alohida (REQUIRES VERIFICATION).
