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
| 1 | Narx manbasi, ogohlantirish, ming ajratgich, narx tarixi, kassa va hisoblangan foyda hisoboti, reconciliation | bajarildi (pul maydoni kurs, guruh va shaxsiy narxda; to'lov, xarajat, oylik formalari Phase 2 va keyingilarda) |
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

## Bosqich 1 — bajarilgan ishlar

Tafsilot: [`EXXO_CHANGELOG.md`](./EXXO_CHANGELOG.md), qoidalar: [`EXXO_FINANCE_RULES.md`](./EXXO_FINANCE_RULES.md) §3a, §6, §7, natijalar: [`EXXO_TEST_RESULTS.md`](./EXXO_TEST_RESULTS.md).

- **Sof modullar** (`node --test` da ishlaydi): `pricing-rules.ts` (manba yorlig'i, `checkPrice`, kurs/guruh/shaxsiy narx tekshiruvi, tarix farqi), `money-input.ts` (ming ajratgich, kursor), `finance-report.ts` (kassa, hisoblangan foyda, ko'prik, tekshiruv holati).
- **Server:** shubhali narxda `409 needsConfirm` (`price-guard.ts`), tarix yozuvi (`price-history.ts`, `PriceChange`), `GET /api/price-history`, `GET /api/finance/report`.
- **Interfeys:** `MoneyInput`, `FormModal` (`money`, `moneyIf`, `help`, `warn` maydonlari), `PriceConfirmDialog` (guruh, kurs, shaxsiy narx uchun bitta), `PriceHistoryModal`, `FinanceReport` (Moliya → "Hisobot"), narx manbasi nishonlari, `Modal` portali.
- **Qoldirildi:** to'lov/xarajat/oylik formalaridagi pul maydoni (Phase 2+), "LXCRM" matnlarini almashtirish (Phase 19), balanslar o'zaro tekshiruvi, parallel hisoblash testi.

## Qaytarish (rollback)

- Kod: shox commit'larini `git revert` (har bosqich alohida commit bo'lgani uchun alohida qaytariladi).
- Sxema: faqat qo'shimcha o'zgarishlar bo'lgani uchun eski kod yangi ustun/jadvallarga e'tibor bermaydi; ma'lumot yo'qolmaydi.
- Production'ga chiqarish alohida qaror: avval Preview + izolyatsiyalangan baza, so'ng foydalanuvchi tasdig'i.
