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
| 1 | Narx manbasi, ogohlantirish, ming ajratgich, narx tarixi, kassa va hisoblangan foyda hisoboti, reconciliation | rejalashtirilgan (keyingi) |
| 2 | To'lov oynasi, usullar/maqsadlar, bo'lib to'lash, qaytarish tarixi va cheki, void (o'chirish o'rniga) | rejalashtirilgan |
| 3 | O'quvchilar bo'limi | rejalashtirilgan |
| 4 | Guruhlar va aqlli jadval | rejalashtirilgan |
| 5 | Kengaytirilgan hisoblash | rejalashtirilgan |
| 6 | Qarzdorlar CRM | rejalashtirilgan |
| 7–8 | Savdo CRM, sinov darslari | rejalashtirilgan |
| 9–10 | Tahlil dashboardi, hisobotlar markazi | rejalashtirilgan |
| 11–12 | Imtihonlar, xodim vazifalari | rejalashtirilgan |
| 13–16 | Mini App, o'yinlashtirish, kutubxona, hujjatlar | rejalashtirilgan |
| 17–19 | Arxiv va sozlamalar, aloqa avtomatlashtirish, UI/UX | rejalashtirilgan |
| 20 | Yakuniy test va yetkazib berish | har bosqich bilan birga |

Holat ustuni har bosqich tugaganda yangilanadi. Bosqichni to'liq tugatmasdan keyingisiga o'tilmaydi; bajarilmagan qismlar aniq yoziladi.

## Bosqich 1 tafsilotlari

- **Sof modul** `src/lib/pricing-rules.ts` (testlanadi): narx manbasi yorlig'i, katta farq/"ming xatosi" aniqlash (masalan 260 vs 260 000), pul maydonini formatlash/tahlil qilish (`260 000` ↔ `260000`).
- **UI:** `MoneyInput` (yozish paytida ming ajratgich), guruh formasida kurs narxini ko'rsatish, guruh kartasida narx manbasi nishoni (KURS / GURUH), ogohlantirish bannerlari. Narxlar o'zi o'zgartirilmaydi.
- **Narx tarixi:** `PriceChange` jadvali (qo'shimcha): obyekt turi/ID, oldingi/yangi qiymat, amal qilish sanasi, kim, sabab. Kurs va guruh narxi o'zgarganda yoziladi.
- **Diagnostika:** faqat o'qiydigan "Narx nomuvofiqliklari" ro'yxati (guruh narxi kurs narxidan keskin farq qiladi).
- **Hisobot:** kassa oqimi (`paidAt` bo'yicha) va hisoblangan daromad (faol hisoblar) alohida; reconciliation: to'lovlar, hisoblar, chegirmalar, qaytarishlar, qarz yig'indisi balanslar bilan mos kelishi.

## Qaytarish (rollback)

- Kod: shox commit'larini `git revert` (har bosqich alohida commit bo'lgani uchun alohida qaytariladi).
- Sxema: faqat qo'shimcha o'zgarishlar bo'lgani uchun eski kod yangi ustun/jadvallarga e'tibor bermaydi; ma'lumot yo'qolmaydi.
- Production'ga chiqarish alohida qaror: avval Preview + izolyatsiyalangan baza, so'ng foydalanuvchi tasdig'i.
