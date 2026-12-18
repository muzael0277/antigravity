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

## 7. Reconciliation tekshiruvlari (Phase 1 hisobotida)

1. `Σ balanslar = Σ to'lov kreditlari − Σ faol hisoblar + Σ qaytarishlar` (o'quvchilar bo'yicha yig'indi bilan markaz yig'indisi bir xil).
2. Hech bir faol hisob uchun `Σ ChargeRefund > Charge.amount` emas.
3. Hech bir to'lov uchun `refundedAmount ≤ amount`.
4. Bir `uniqueKey` ikki marta uchramaydi (DB UNIQUE kafolatlaydi; hisobotda tekshiriladi).
5. Hisoblash boshlanishidan oldingi to'lovlar balansga kirmagani ko'rsatiladi (qarz sun'iy ortib ketmasligi uchun).
