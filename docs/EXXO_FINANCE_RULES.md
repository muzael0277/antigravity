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
- **To'lovni qaytarish**: pul talabaga qaytariladi. (Phase 2 dan: har bir qaytarish alohida `PaymentRefund` yozuvi; `Payment.refundedAmount` yig'indi sifatida saqlanadi, shu sababli balans formulasi o'zgarmaydi.)

## 6. Hisobotlar: kassa va hisoblangan foyda (Phase 1)

Ikkalasi alohida ko'rsatiladi va hech qachon aralashtirilmaydi.

**Kassa oqimi (cash flow)** — pul qachon kirdi/chiqdi:
```
kirim  = Σ Payment.amount        (paidAt shu oyda)
qaytarish = Σ to'lov qaytarishlari (qaytarilgan sana shu oyda)
chiqim = Σ Expense.amount        (spentAt shu oyda; ish haqi ham)
sof kassa = kirim − qaytarish − chiqim
```
Chegirma kassaga kirmaydi (pul emas).

**Hisoblangan daromad (accrual)** — qaysi davr uchun xizmat ko'rsatildi:
```
daromad = Σ faol Charge (net: − ChargeRefund), kind ≠ OPENING, davri shu oy
chegirma = Σ Payment.discount     (shu oy yozilgan)
xarajat  = Σ Expense (SALARY: salaryMonth bo'yicha; boshqalar: spentAt oyi bo'yicha)
hisoblangan foyda = daromad − chegirma − xarajat
```
Eski qarz (`OPENING`) o'tgan davr qarzi bo'lgani uchun joriy oy daromadiga kirmaydi.

Mavjud `GET /api/finance` ning `summary.totalIncome/netProfit` (to'lovning `forMonth`i bo'yicha) o'zgarishsiz qoladi (orqaga moslik); yangi hisobotlar alohida maydonlarda beriladi va yorliqlari aniq bo'ladi.

**Ko'prik (bridge).** Ikkala ko'rsatkich nega farq qilishi hisobotda tenglik bilan ko'rsatiladi:
```
hisoblangan foyda − sof kassa = debitorlik o'zgarishi − xarajat vaqti farqi
debitorlik o'zgarishi = (daromad − chegirma) − (kirim − qaytarish)
xarajat vaqti farqi   = hisoblangan xarajat − kassa chiqimi
```
Tenglik buzilsa, hisobot FAIL beradi (dasturiy xato belgisi).

**Ikki marta hisoblamaslik** (integratsiya testida aniq summalar bilan tasdiqlangan):
- chegirma pul kirimi emas: kassada yo'q, hisob-kitobda daromadni kamaytiradi;
- bekor qilingan hisob (`CANCELLED`) va eski qarz (`OPENING`) daromadga kirmaydi (eski qarz alohida qator sifatida ko'rsatiladi);
- hisob boshlanishidan oldingi to'lov kassada ko'rinadi, balansga kirmaydi (alohida tekshiruvda sanaladi);
- oylik ish haqi hisoblangan xarajatda `salaryMonth` oyi bo'yicha, kassada to'langan kuni bo'yicha.

**Qaytarishlar haqida cheklov.** Eski ma'lumotda qaytarish to'lov darajasida yig'indi sifatida va oxirgi qaytarish sanasi bilan saqlangan, shuning uchun bir to'lovdan bir necha oyda qaytarilgan bo'lsa, kassadagi qaytarish taxminiy (hisobotda yozilgan). Phase 2 da har bir qaytarish alohida yozuv bo'ladi.

Hisobot: `GET /api/finance/report?month=YYYY-MM` (ruxsat `finance: ko'rish`; noto'g'ri oy joriy Toshkent oyiga tushadi), interfeysda Moliya → "Hisobot". Faqat o'qiydi.

## 7. Reconciliation tekshiruvlari (Phase 1 hisobotida, sakkizta)

| ID | Jiddiylik | Tekshiradi |
| --- | --- | --- |
| `payments-over-refunded` | FAIL | har bir to'lov uchun `refundedAmount ≤ amount` |
| `charges-over-refunded` | FAIL | faol hisob uchun `Σ ChargeRefund` hisob summasidan oshmaydi va manfiy emas |
| `payments-nonpositive` | FAIL | to'lov summasi 0 dan katta |
| `payments-before-billing` | WARN | hisob boshlanishidan oldingi to'lovlar balansga kirmaydi (qarz sun'iy ortib ketmasligi uchun ko'rsatiladi) |
| `duplicate-payments` | WARN | tanlangan oyda bir kunda bir xil o'quvchi, summa va usulda bir necha to'lov (ortiqcha qismi summa sifatida) |
| `orphan-receipts` | WARN | to'lovi o'chirilgan cheklar (eski qattiq o'chirish, F-03) |
| `price-anomalies` | WARN | shubhali kurs va guruh narxlari (§3a qoidasi bilan); ro'yxat hisobotda alohida |
| `bridge-balanced` | FAIL | kassa ↔ hisob-kitob ko'prigi tenglashadi |

Umumiy holat: birorta FAIL bo'lsa FAIL, aks holda birorta WARN bo'lsa WARN, aks holda OK.

Hisobotga kiritilmagan (keyingi bosqichlarga):
1. `Σ o'quvchi balanslari = Σ to'lov kreditlari − Σ faol hisoblar + Σ qaytarishlar` o'zaro tekshiruvi (hisobot faqat joriy qarz va oldindan to'lovni `getBalances` dan oladi; mustaqil qayta hisoblash bilan taqqoslanmaydi, REQUIRES VERIFICATION).
2. `uniqueKey` takrori tekshiruvi: DB UNIQUE cheklovi kafolatlagani uchun hisobotda ma'nosiz; parallel hisoblash testi alohida (REQUIRES VERIFICATION).
