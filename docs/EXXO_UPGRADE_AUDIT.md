# EXXO CRM — yangilash auditi (Phase 0)

Sana: 2026-12-18 · Asos: `origin/main` @ `d8a9705` · Ishchi shox: `claude/confident-wozniak-0zb2pb`

Bu hujjat "EXXO CRM upgrade" topshirig'ining 0-bosqichi (majburiy audit). Har bir so'ralgan imkoniyat
quyidagi belgilardan biri bilan baholangan. Hech narsa "tayyor" deb yozilmagan, agar kodda ko'rilmagan bo'lsa.

| Belgi | Ma'nosi |
| --- | --- |
| IMPLEMENTED | Kodda bor va ishlaydi (dalil: fayl/test) |
| PARTIALLY IMPLEMENTED | Bor, lekin topshiriqdagi talablarning bir qismi yo'q |
| MISSING | Umuman yo'q |
| REQUIRES VERIFICATION | Kodda iz bor, lekin ishlashi/to'liqligi tekshirilmagan |
| BUG | Aniq xato yoki xavfli xatti-harakat |
| NEEDS REFACTORING | Ishlaydi, lekin talabga to'g'ri kelmaydigan tuzilma |

## 1. Muhit va bazaviy tekshiruv

| Tekshiruv | Natija |
| --- | --- |
| `npm test` (`node --test src/lib/*.test.ts`) | 214/214 o'tdi (21 fayl) |
| `npx tsc --noEmit` | xatosiz (Prisma klienti `prisma generate` bilan yangilangach; eski klient 17 ta soxta xato bergan) |
| `npx eslint` | xatosiz |
| `next build` | muvaffaqiyatli, **faqat izolyatsiyalangan bazada** (`exxo_upgrade`) |
| `prisma db push` | bo'sh izolyatsiyalangan bazaga muvaffaqiyatli; `--accept-data-loss` ishlatilmagan |

Cheklov: sandbox `crm.exxo.uz` va production bazasiga ulana olmaydi (va ulanmasligi kerak). Production
ma'lumotlariga asoslangan har qanday xulosa "REQUIRES VERIFICATION" deb belgilangan.

**Muhim xavf (build skripti).** `npm run build` = `prisma generate && prisma db push && next build`.
Vercel har bir build'da (Preview shoxlar ham) sozlangan `DATABASE_URL` ga `db push` qiladi. Shuning uchun
barcha sxema o'zgarishlari **faqat qo'shimcha** (yangi jadval, yangi nullable/default ustun, yangi enum qiymati)
bo'lishi shart. `--accept-data-loss` yo'q, ya'ni halokatli o'zgarish build'ni yiqitadi, ma'lumotni o'chirmaydi.

## 2. Shoxlar holati

| Shox | Holat |
| --- | --- |
| `feature/edusys-gaps` | `main` ichida (billing, ish haqi, SMS, onlayn test, rollar/audit, dizayn tizimi) |
| `feature/xprinter-receipts` | `main` ichida (80mm chek) |
| `feature/opening-debts` | `main` ichida; shoxda "ahead 2" ko'rinishi squash-merge qoldig'i (farq: 2 qatorli tugma, `main`da yangiroq) |
| `feature/telegram-tariffs-agent` | `main` ichida |
| `feature/platform-control` | `main` ichida |

Ko'chirish uchun tugallanmagan ish topilmadi.

## 3. Arxitektura xaritasi

- **Stek:** Next.js 16 (App Router, `cacheComponents`), React 19, TypeScript, Tailwind 4, Prisma 6, PostgreSQL, jose JWT (`crm_token`).
- **Tenant:** har bir jadvalda `centerId`; route'lar `getCurrentUser()` dan `centerId` oladi; tashqi ID'lar `tenant.ts` (`userInCenter`, `groupInCenter`...) bilan tekshiriladi. Mijoz yuborgan `centerId` hech qayerda ishlatilmaydi (tekshirildi: `courses`, `groups`, `finance`, `students/[id]/billing`).
- **Huquqlar:** 20 bo'lim × 4 amal matritsasi (`access-core.ts`), `can()/getAccess()` (`permissions.ts`), maxsus rollar, `AuditLog`.
- **Moliya modeli:** balans = to'lovlar (summa + chegirma − qaytarilgan) − faol `Charge` + `ChargeRefund`. Manfiy = qarz. Narx ustuvorligi: `StudentPrice` > `Group.price` > `Course`. `Charge.uniqueKey` UNIQUE takror hisobni to'sadi. Avtomatik hisoblash `BILLING_AUTO_CHARGE=1` bo'lgandagina (hozir o'chiq).
- **Chek:** `Receipt` (markaz ichida ketma-ket raqam, JSON nusxa), 80mm brauzerdan chop etiladi.
- **Ish haqi:** `SalaryRate` (4 tur), jonli hisob `salary.ts` + `salary-service.ts`, to'lov `Expense(SALARY, salaryMonth)`.
- **Xabarlar:** `MessageRule/Template/Log` (Eskiz SMS + Telegram), `dedupeKey` UNIQUE, `SMS_DRY_RUN`.
- **Autentifikatsiya route'lari:** barcha himoyalangan route'lar auth yordamchisidan o'tadi (`getCurrentUser`, `requireMessagesUser`, `requireAiChatUser`, `requireCenterAdmin`, `currentExamUser`, `canEnterOpeningDebts`). Autentifikatsiyasiz ochiq faqat: login/register/forgot/reset, Google/Telegram kirish, webhook'lar (maxfiy kalit bilan), cron (`CRON_SECRET`), `content/media/[id]/[token]` (token bilan). `exams/*` va `social/link-code` ichki ruxsatlari REQUIRES VERIFICATION (alohida tekshiriladi).
- **Hajm:** 75 API route, 28 sahifa, 56 komponent, 62 lib fayl, 54 Prisma model/enum.

## 4. Topilgan xato va xavflar

Har bir band kod dalili bilan. Jiddiylik: **Y** yuqori, **O** o'rta, **P** past.

| # | Jiddiylik | Belgi | Tavsif | Dalil |
| --- | --- | --- | --- | --- |
| F-01 | Y | BUG | To'lov formasi server xatosini yutadi: 409 (takror), 400 (tekshiruv), 403, 500 da foydalanuvchi hech narsa ko'rmaydi, modal ochiq qoladi, takror bosish xavfi | `FinanceManager.tsx` `handleAddPayment`: `if (res.ok) {...}`, `else` yo'q |
| F-02 | Y | BUG/RISK | `Group.price` kurs narxini **ovozsiz** bosib o'tadi. API `0…2 000 000 000` oralig'idagi har qanday butun sonni qabul qiladi, formada ming ajratgich, kursdan meros narx va ogohlantirish yo'q. `260` kiritilsa, 260 000 so'mlik kurs uchun oyiga **260 so'm** hisoblanadi. 260000 (kurs) va 260 (guruh) kuzatuvining eng ehtimoliy sababi | `billing.ts` `resolvePricing`, `parseGroupPricing`; `GroupsManager.tsx` forma `type: 'number'`, karta narx manbasini ko'rsatmaydi |
| F-03 | Y | BUG | To'lovni **qattiq o'chirish** mumkin (`DELETE /api/finance?type=payment`). Pul yozuvi yo'qoladi, chek `paymentId=NULL` bo'lib qoladi, daromad orqaga qarab o'zgaradi. "Asl tranzaksiyani o'chirma" qoidasiga zid | `finance/route.ts` `DELETE`; `Receipt.payment onDelete: SetNull` |
| F-04 | Y | NEEDS REFACTORING | To'lov summasi/chegirma/oy/usul/o'quvchi joyida tahrirlanadi (audit bor, lekin chek nusxasi eski qiymatda qoladi: chek ≠ to'lov) | `finance/route.ts` `PATCH` |
| F-05 | O | BUG | Qaytarish bitta yig'indi: `Payment.refundedAmount/refundedAt/refundNote` ustiga yoziladi. Ko'p bosqichli qisman qaytarishda tarix (vaqt, sabab, xodim) yo'qoladi; qaytarish cheki yo'q; `refundPayment` o'qish-so'ng-yozish (qulf/tranzaksiyasiz), parallel qaytarishda yangilanish yo'qolishi mumkin | `billing-service.ts` `refundPayment` |
| F-06 | O | BUG | Takror to'lovdan himoya "tekshir-so'ng-yoz" (atomik emas) va faqat "bir kunda bir xil summa/usul/oy". Idempotentlik kaliti yo'q: parallel ikki so'rov o'tib ketishi mumkin; aksincha, bir kunda ikki xil maqsadli bir xil summa noto'g'ri 409 oladi | `finance/route.ts` `POST` |
| F-07 | O | BUG/NEEDS REFACTORING | "Sof foyda" asoslari aralash: daromad `forMonth` bo'yicha, xarajat `spentAt` bo'yicha; qaytarish asl to'lov oyidan ayriladi (qaytarilgan sanada emas). Kassa oqimi va hisoblangan (accrual) foyda ajratilmagan. To'lovlar ro'yxati `take:100`, jami esa hammasidan | `finance/route.ts` `GET` |
| F-08 | O | MISSING | To'lov maqsadi (o'qish/kitob/imtihon...), Uzum va maxsus usul, bo'lib to'lash, chegirma sababi yo'q (`PaymentMethod` enum 5 qiymat) | `schema.prisma` `Payment`, enum |
| F-09 | P | PARTIALLY | `Payment`da `createdById` va `createdAt` yo'q; kassir faqat chek nusxasi/auditda | `schema.prisma` |
| F-10 | O | RISK | To'lov formasida birinchi o'quvchi avtomatik tanlanadi (`setStudentId(prev => prev \|\| students[0].id)`), qidiruv yo'q, izoh (`notes`) yuborilmaydi: noto'g'ri o'quvchiga to'lov yozish xavfi | `FinanceManager.tsx` `applyFinance`, `handleAddPayment` |
| F-11 | O | NEEDS REFACTORING | Mijoz tomonidagi `effectivePricing` server `resolvePricing`ni takrorlaydi (ikki manba) | `GroupsManager.tsx` |
| F-12 | O | NEEDS REFACTORING | Dars kunlari faqat 3 tayyor naqsh (Du-Chor-Ju / Se-Pay-Sha / Har kuni = Du–Sha); yakshanba tanlanmaydi; bitta boshlanish/tugash vaqti | `schedule.ts` `DAY_OPTIONS`; `Group` modeli |
| F-13 | P | RISK | Guruh narxi `0` API orqali qabul qilinadi → guruh jim tekin bo'lib qoladi (avtomatik hisob `amount<=0` ni o'tkazib yuboradi) | `parseGroupPricing`, `ensureMonthly` |
| F-14 | P | RISK | `debtSummary` har `GET /api/finance`da barcha o'quvchi balansini yig'adi (O(N)); hozircha yetarli, katta markazda sekinlashadi | `billing-service.ts` |
| F-15 | P | RISK | Eski qarz (`OPENING`) kalendar oy tushumi emas, lekin hisobot qoidasi hujjatlashtirilmagan | `opening-debt.ts` |

## 5. Imkoniyatlar bo'yicha tasnif

### Phase 1 — Moliyaviy to'g'rilik

"Belgi" va "Izoh" ustunlari Phase 0 dagi holatni ko'rsatadi (dalil sifatida saqlangan); oxirgi ustun Phase 1 tugagach to'ldirildi.

| Imkoniyat | Belgi | Izoh | Phase 1 natijasi |
| --- | --- | --- | --- |
| Narx konveyeri (Kurs/Guruh/Shaxsiy) | IMPLEMENTED | `resolvePricing`, `billing.test.ts` | o'zgarmadi; interfeys ham endi shu funksiyadan foydalanadi |
| Hisob surati (unitPrice, priceSource, amount) | IMPLEMENTED | `Charge` ustunlari, o'zgartirilmaydi | o'zgarmadi, tarixiy hisoblarga tegilmadi |
| Takror avtomatik hisobdan himoya | IMPLEMENTED | `Charge.uniqueKey` UNIQUE, testlangan | o'zgarmadi; parallel ishga tushirish testi yozilmadi (REQUIRES VERIFICATION) |
| 260000 va 260 farqini tekshirish | BUG (F-02) | Production ma'lumotisiz sababi qat'iy isbotlanmaydi; kod yo'li aniq | IMPLEMENTED: server 409 + tasdiq, formada ogohlantirish, hisobotda ro'yxat. Production sababi baribir REQUIRES VERIFICATION |
| Narx manbasi belgisi (COURSE/GROUP/PERSONAL) | PARTIALLY | `Charge.priceSource` bor; guruh ro'yxati/formasida ko'rsatilmaydi | IMPLEMENTED: guruh kartasi, o'quvchi profili; bitta yorliq manbasi `priceSourceLabel` |
| Guruh formasida kurs narxini ko'rsatish | MISSING | faqat "Bo'sh — kurs narxi" | IMPLEMENTED: "Bo'sh qoldirilsa kurs narxi qo'llanadi: 260 000 so'm" |
| Aniq shaxsiy narx boshqaruvi | PARTIALLY | `StudentPrice` (PRICE/PERCENT/AMOUNT) profilda bor | IMPLEMENTED: pul maydoni, chegirmasiz narx va natija narx izohi, ogohlantirish, server tasdig'i |
| Yozish paytida ming ajratgich | MISSING | barcha pul maydonlari `type=number` | PARTIALLY: kurs, guruh va shaxsiy narx maydonlarida bor (`MoneyInput`); to'lov, xarajat, oylik formalari keyingi bosqichlarda |
| Katta farq ogohlantirishi | MISSING | | IMPLEMENTED: 0, 1000 dan kam, 2 barobar (ogohlantirish), 10 barobar (tasdiq) |
| Narx o'zgarishi tarixi (oldingi, yangi, sana, kim, sabab) | PARTIALLY | `AuditLog` before/after bor; tuzilgan tarix va sabab yo'q | IMPLEMENTED: kurs va guruh uchun `PriceChange`. Shaxsiy narx tarixi: `StudentPrice` qatorlari + `AuditLog` (alohida nusxa yo'q) |
| Mijoz/server narx qoidalari bir xil | NEEDS REFACTORING | F-11 | IMPLEMENTED: bitta sof modul `pricing-rules.ts`, mijoz va server shuni chaqiradi |
| Moliyaviy reconciliation hisoboti | MISSING | | IMPLEMENTED: 8 tekshiruv (`EXXO_FINANCE_RULES.md` §7); o'quvchi balanslari o'zaro tekshiruvi keyingi bosqichga |
| Ikki marta hisoblamaslik (daromad/hisob/chegirma/qaytarish/qarz) | REQUIRES VERIFICATION | testlar yoziladi (Phase 1) | VERIFIED (hisobot arifmetikasi): bekor qilingan hisob, eski qarz va chegirma kassaga/daromadga ikki marta kirmasligi integratsiya testida aniq summalar bilan tasdiqlandi |
| Kassa oqimi va hisoblangan foydani ajratish | MISSING | F-07 | IMPLEMENTED: ikkita alohida blok + ularni bog'lovchi "ko'prik" |

### Phase 1 dan keyin xatolar holati

| # | Holat | Izoh |
| --- | --- | --- |
| F-02 | TUZATILDI | Server 409 `needsConfirm` (guruh, kurs, shaxsiy narx), forma ogohlantirishi, manba nishoni. Mavjud narxlar o'zgartirilmagan |
| F-07 | TUZATILDI (hisobotda) | Yangi `GET /api/finance/report`. Eski `GET /api/finance` `summary` kalitlari o'zgarishsiz (orqaga moslik): u hali `forMonth` bo'yicha |
| F-11 | TUZATILDI | `effectivePricingView` → `resolvePricing`; mijozdagi nusxa olib tashlandi |
| F-13 | TUZATILDI | Guruh narxi 0 tasdiq talab qiladi (jim tekin bo'lmaydi) |
| F-15 | TUZATILDI | Eski qarz qoidasi `EXXO_FINANCE_RULES.md` §6 da yozilgan va hisobotda alohida ko'rsatiladi |
| F-01, F-03…F-06, F-08…F-10 | TUZATILDI (Phase 2) | pastdagi "Phase 2 dan keyin" jadvallariga qarang |
| F-12 | TUZATILDI (Phase 4) | istalgan hafta kunlari, yakshanba, kun bo'yicha vaqt (`scheduleJson`) |
| F-14 | OCHIQ | `debtSummary` O(N); yangi hisobot ham `getBalances` ni bir marta chaqiradi (katta markazda kuzatiladi) |

Phase 1 jarayonida topilgan yangi bandlar:

| # | Jiddiylik | Belgi | Tavsif | Holat |
| --- | --- | --- | --- | --- |
| F-16 | P | NEEDS REFACTORING | Foydalanuvchiga ko'rinadigan matnlarda ~44 ta eski "LXCRM" nomi (25 fayl): suzuvchi "LXCRM AI" tugmasi, boshlang'ich yo'riqnoma sarlavhasi, xat/Telegram/Excel matnlari | OCHIQ, Phase 19. Faqat ko'rinadigan matn almashtiriladi; ichki identifikatorlarga TEGILMAYDI: `lxcrm-jwt::` (JWT zaxira kaliti, o'zgarsa barcha sessiyalar yaroqsiz bo'ladi), localStorage `lxcrm-theme`, `lxcrm.autoReceipt`, env `LXCRM_GEMINI_KEY` |
| F-17 | O | BUG | `Modal` o'z konteyneri ichida chizilgan, sahifa o'ramida `animate-fade-in-up` (`transform` + `forwards`) bor, shu sababli `position: fixed` ko'rinish oynasiga emas, o'ramga bog'langan: uzun sahifada oyna o'ram o'rtasida, ko'rinmay qolishi mumkin | TUZATILDI: `Modal` `document.body` ga portal orqali chiziladi; brauzer testida tasdiqlandi |
| F-18 | P | REQUIRES VERIFICATION | Imtihon to'liq ekran ko'rinishlari (`ExamResults.tsx`, `ExamTaker.tsx`, `fixed inset-0 z-[60]`) ham xuddi shu konteyner muammosiga duch kelishi mumkin | Phase 11 da tekshiriladi |

### Phase 2 — To'lovlar
| Imkoniyat | Belgi |
| --- | --- |
| To'lov oynasi: qidiruv (ism/telefon/ID) | MISSING (oddiy select) |
| Rasm, balans, qarz, guruh/kurs ko'rsatish | MISSING (foto maydoni ham yo'q) |
| Sana/vaqt, hisob davri tanlash | PARTIALLY (`forMonth` mavjud, oynada tanlanmaydi; `paidAt` faqat hozir) |
| Chegirma + sabab | PARTIALLY (chegirma bor, sabab yo'q) |
| Usullar: Naqd, Karta, Click, Payme, Bank o'tkazma | IMPLEMENTED |
| Usullar: Uzum, maxsus | MISSING |
| Maqsadlar (o'qish, kitob, imtihon, ro'yxat...) | MISSING |
| Bo'lib to'lash (split) | MISSING |
| Guruh/hisobga taqsimlash | MISSING (balans modeli bitta hovuz: loyiha qarori, tarixiy to'lovlar taqsimlanmagan holda saqlanadi) |
| Qisman/to'liq qaytarish tarixi, qaytarish cheki | BUG/MISSING (F-05) |
| Avto-chop | IMPLEMENTED (Xprinter) |
| Chek oldindan ko'rish, "keyingi balans" | MISSING |
| Asl tranzaksiyani o'chirmaslik | BUG (F-03) |

#### Phase 2 dan keyin (2026-12-19)

| Imkoniyat | Holat |
| --- | --- |
| To'lov oynasi: ism, telefon, ID bo'yicha qidiruv | IMPLEMENTED (`PaymentModal`, `GET /api/finance/students`; natijada balans, qarz, guruhlar; avtomatik tanlash yo'q) |
| O'quvchi rasmi | MISSING (sxemada rasm maydoni yo'q; keyingi bosqichlar) |
| Balans, qarz, guruh ko'rsatish | IMPLEMENTED (guruh nomi bilan; kurs nomi alohida ko'rsatilmaydi) |
| Sana/vaqt, hisob davri | PARTIALLY (davr "Qaysi oy uchun" tanlanadi; `paidAt` hozirgi vaqt, qo'lda sana yo'q) |
| Chegirma + sabab | IMPLEMENTED (sabab majburiy, kamida 3 belgi) |
| Usullar: Uzum, maxsus | IMPLEMENTED (`UZUM`, `OTHER` + `methodLabel`; hisobotda alohida qator) |
| Maqsadlar (o'qish, ro'yxatdan o'tish, kitob, imtihon, boshqa) | IMPLEMENTED (faqat o'qish balansga kiradi) |
| Bo'lib to'lash | IMPLEMENTED (1…6 qator, bitta `batchId`, bitta chek) |
| Guruh/hisobga taqsimlash | PARTIALLY (guruhga belgi faqat hisobot uchun; balans bitta hovuz: loyiha qarori) |
| Qisman/to'liq qaytarish tarixi va cheki | IMPLEMENTED (`PaymentRefund`, "Qaytarish cheki", atomik) |
| Avto-chop | IMPLEMENTED (to'lov va qaytarish cheki; haqiqiy printerda REQUIRES VERIFICATION) |
| Chek oldindan ko'rish, chekda "keyingi balans" | MISSING (to'lov oynasida "Balans: eski → yangi" xulosasi bor, chekda yo'q) |
| Asl tranzaksiyani o'chirmaslik | IMPLEMENTED (void; `DELETE` 400; `PATCH` faqat izoh) |
| Takror to'lovdan himoya | IMPLEMENTED (idempotentlik kaliti + 10 daqiqalik tasdiq; parallel testda tasdiqlangan) |

| # | Holat | Izoh |
| --- | --- | --- |
| F-01 | TUZATILDI | Forma server xatosini ko'rsatadi; 409 takror ogohlantirishi tasdiq oynasi bilan |
| F-03 | TUZATILDI | Qattiq o'chirish yo'q: sabab bilan bekor qilish (void); `DELETE` 400 |
| F-04 | TUZATILDI | Tahrirda faqat izoh; summa, chegirma, usul, oy, o'quvchi o'zgarmaydi |
| F-05 | TUZATILDI | `PaymentRefund` (har qaytarish alohida), sabab majburiy, atomik shartli `UPDATE`, qaytarish cheki; 6 parallel qaytarishda summa oshmaydi (integratsiya testi) |
| F-06 | TUZATILDI | Idempotentlik kaliti (UNIQUE `(center_id, key)`) + yumshoq tasdiq; 6 parallel bir xil kalitli so'rov = 1 to'lov (integratsiya testi) |
| F-08 | TUZATILDI | Uzum, maxsus usul, maqsadlar, bo'lib to'lash, chegirma sababi |
| F-09 | TUZATILDI | `createdById` (kassir), qaytarish va bekor qilishda ham; vaqt `paidAt` |
| F-10 | TUZATILDI | Avtomatik tanlash yo'q, qidiruv, izoh yuboriladi |

Phase 2 da qoldirilganlar: `paidAt` ni qo'lda tanlash (orqa sana), o'quvchi rasmi, chek oldindan ko'rish va chekda keyingi balans, to'lovni boshqa o'quvchiga ko'chirish (hozircha bekor qilish va qayta kiritish), xarajat/oylik formalaridagi pul maydoni (Phase 19).

### Phase 3 — O'quvchilar bo'limi
| Imkoniyat | Belgi |
| --- | --- |
| Ro'yxat, qidiruv, filtr | PARTIALLY (`UsersManager`, umumiy foydalanuvchilar sahifasi) |
| Profil (balans, to'lov, hisob, muzlatish, narx, a'zolik) | PARTIALLY (`StudentProfile`, moliya yo'nalishida; 15 yorliqli profil yo'q) |
| Jins, foto, manzil, ko'p vasiy, teglar, maxsus maydonlar | MISSING (`User`da faqat `birthDate`; ota-ona hisoblari `ParentStudent` orqali = qisman vasiy) |
| Guruhga qo'shish/ko'chirish | IMPLEMENTED (`enrollStudent`, `transferStudent`) |
| Muzlatish/davom ettirish | IMPLEMENTED (guruh bo'yicha `GroupFreeze`) |
| Filialga ko'chirish | REQUIRES VERIFICATION |
| Chegirma | IMPLEMENTED (`StudentPrice`) |
| Shartnoma, kirish kartasi | MISSING |
| Arxivlash/tiklash | PARTIALLY (`isActive`; markaziy arxiv yo'q) |
| Hisob faolligi ≠ ro'yxat holati | PARTIALLY |

#### Phase 3 dan keyin (2026-12-19)
| Imkoniyat | Belgi |
| --- | --- |
| Alohida "O'quvchilar" bo'limi (`/dashboard/students`): qidiruv, 9 filtr (sonlari bilan), teg, filial, tartib, sahifalash | TUZATILDI/YANGI |
| 15 bo'limli profil (`/dashboard/students/[id]`), bo'lim ko'rinishi huquqqa qarab serverda hal qilinadi | YANGI |
| Jins, surat, manzil, maktab, sinf, smena, ro'yxatdan o'tgan sana, teglar, qo'shimcha maydonlar (`CustomFieldDef`) | YANGI |
| Bir nechta ota-ona/vasiy kontakti (`StudentGuardian`), asosiy kontakt belgisi | YANGI |
| Izohlar (`StudentNote`), hujjatlar va raqamli shartnoma (`StudentDocument`, SH-YYYY-NNNN) | YANGI |
| Kirish kartasi (bir martalik yangi parol yoki faqat login) | YANGI |
| O'quv holati (`StudentStatus`) hisob faolligidan (`isActive`) mustaqil; arxivlash sabab bilan, tiklash | YANGI |
| Guruhga qo'shish/ko'chirish/chiqarish, filialga ko'chirish (tasdiq bilan; moliyaviy tarix o'zgarmaydi) | YANGI (profil ichidan) |
| A'zolikni davom ettirish (`resumeFreeze`: muzlatishni sanadan tugatish) | YANGI |
| Arxivdagi o'quvchini guruhga qo'shish taqiqlandi (409) | YANGI |
| Imtihonlar, ballar va tangalar, kutubxona yorliqlari | HALOL PLACEHOLDER (Phase 11, 14, 15) |

Phase 3 da qoldirilganlar: shartnoma shablonini sozlamalarda tahrirlash va boshqa hujjat shablonlari (Phase 16), ketish sabablari katalogi va markaziy arxiv sahifasi (Phase 17), o'quvchi suratini ro'yxatda yirik ko'rsatish, ommaviy amallar. `UsersManager` (Jamoa va Foydalanuvchilar) o'zgarishsiz qoldi.

### Phase 4 — Guruhlar va jadval
| Imkoniyat | Belgi |
| --- | --- |
| Istalgan hafta kunlari (yakshanba ham) | NEEDS REFACTORING (F-12) |
| Kun bo'yicha alohida vaqt | MISSING |
| Boshlanish/tugash sanasi, sig'im/bandlik, kutish ro'yxati | MISSING |
| Yordamchi o'qituvchi | MISSING |
| Xonalar | IMPLEMENTED (`Room`, `CoursesRoomsManager`) |
| O'qituvchi/xona to'qnashuvi | IMPLEMENTED (`checkGroupRules`) |
| O'quvchi to'qnashuvi, bayramlar | MISSING |
| Bekor/ko'chirilgan/almashtirilgan/qo'shimcha/qoplash darsi | MISSING (`LessonSession`da faqat sana, mavzu, uy vazifasi) |
| Kalendar, jadval ko'rinishlari | MISSING (REQUIRES VERIFICATION: davomat sahifasi sana tanlaydi) |
| Guruh profili yorliqlari, nusxalash, bitiruv | MISSING (arxivlash bor) |

#### Phase 4 dan keyin (2026-12-19)
| Imkoniyat | Belgi |
| --- | --- |
| Istalgan hafta kunlari (yakshanba ham), kun bo'yicha vaqt | IMPLEMENTED (F-12 tuzatildi) |
| Boshlanish/tugash sanasi, sig'im, bandlik foizi, kutish ro'yxati, yordamchi o'qituvchi, o'quv holati | IMPLEMENTED |
| O'qituvchi, xona va o'quvchi to'qnashuvi | IMPLEMENTED (haftalik naqsh va sana darajasida; server) |
| Bayramlar, bekor, ko'chirilgan, o'rinbosar, qo'shimcha, qoplash darslari | IMPLEMENTED |
| Kun/hafta/oy kalendari, o'qituvchi/xona/filial jadvali | IMPLEMENTED |
| Guruh profili (10 bo'lim), nusxalash, bitirish | IMPLEMENTED (Imtihonlar va Ballar bo'limlari Phase 11/14 gacha izoh bilan) |
| Istisnolarning Telegram bot, portal va davomat (`LessonSession`) bilan bog'lanishi | OCHIQ (bot/portal eski xulosa ustunlarini o'qiydi) |

### Phase 5 — Kengaytirilgan hisoblash
| Imkoniyat | Belgi |
| --- | --- |
| Kalendar oy, darsbay, paket (yangilanish) | IMPLEMENTED |
| Oy o'rtasida qo'shilish (proporsiya), muzlatish, kelmagan dars qoidasi | IMPLEMENTED |
| Har 30 kun, ko'p oylik, choraklik, yillik, maxsus oraliq, to'lov kuni, imtiyozli kun | MISSING |
| Hisoblash oldindan ko'rish | MISSING (REQUIRES VERIFICATION: `RunChargesButton` darhol ishlaydi) |
| Idempotent / auditlanadigan | IMPLEMENTED (uniqueKey, audit) |
| Tranzaksiyali | PARTIALLY (qaytarish `FOR UPDATE` tranzaksiyada; hisob yaratish alohida) |
| Fon ishlari monitoringi va qayta urinish | MISSING (cron JSON qaytaradi, jadval yo'q) |

#### Phase 5 dan keyin (2026-12-19)
| Imkoniyat | Belgi |
| --- | --- |
| Har 30 kun, bir necha oy (1–24), chorak, yillik, maxsus oraliq (1–366 kun), hisoblash kuni (1–28) | IMPLEMENTED (kurs va guruh darajasida; guruh kursni bosadi; faqat oylik narxli kurslar uchun) |
| Birinchi (to'liq bo'lmagan) davr, oy o'rtasida qo'shilish | IMPLEMENTED (markaz siyosati: mutanosib / to'liq / tekin) |
| Bayram qoidasi, uzrli kelmaslik qoidasi, imtiyozli kunlar | IMPLEMENTED (imtiyozli kun Phase 6 da qarz yoshiga ulandi: to'lov muddati = davr boshi + imtiyozli kunlar) |
| Hisoblash oldindan ko'rish | IMPLEMENTED (`previewDueCharges`: haqiqiy ishga tushirish bilan bir xil kod yo'li, hech narsa yozmaydi) |
| Tranzaksiyali | IMPLEMENTED (hisob + boshlang'ich muzlatish qaytarishi bitta tranzaksiyada) |
| Fon ishlari monitoringi va qayta urinish | IMPLEMENTED (`job_runs`, `/dashboard/jobs`; hisoblash va avtomatik xabarlar qayta uriniladi, post joylash faqat ko'rinadi) |
| Paketni avtomatik yangilash, muzlatish davrlari | Paket yangilash va muzlatish avvaldan bor (Phase 1–2 holatida) |
| Chegirmalarning amal qilish sanasi | O'zgarmagan (shaxsiy narx `effectiveFrom` bilan avvaldan bor) |

### Phase 6 — Qarzdorlar CRM
| Imkoniyat | Belgi |
| --- | --- |
| Aloqa holati va izoh | PARTIALLY (`DebtorNote`, har o'quvchiga bitta, tarix yo'q) |
| Mas'ul menejer, va'da sanasi, tarix | MISSING |
| Qarz yoshi (1–7, 8–15, 16–30, 31–60, 60+) | MISSING |
| Ommaviy SMS/Telegram qarzdorlarga | PARTIALLY (xabarlar auditoriyasi) |
| Takror eslatmadan himoya | IMPLEMENTED (`dedupeKey`) |

#### Phase 6 dan keyin (2026-12-19)
| Imkoniyat | Belgi |
| --- | --- |
| Aloqa holatlari: bog'lanilmagan, javob bermadi, bog'lanildi, to'lashga va'da berdi, qisman to'langan, kechiktirildi, hal qilindi | IMPLEMENTED (eski "Rad etdi" holati ham saqlangan) |
| Mas'ul menejer, oxirgi/keyingi bog'lanish, va'da sanasi va summasi, izoh | IMPLEMENTED (`DebtorNote` ustunlari; mas'ul faqat ADMIN/MANAGER/RECEPTION/ACCOUNTANT) |
| To'liq bog'lanish tarixi | IMPLEMENTED (`debtor_contacts`, faqat qo'shiladi; har yozuvda o'sha paytdagi qarz) |
| Qarz yoshi va 1–7 / 8–15 / 16–30 / 31–60 / 60+ hisoboti | IMPLEMENTED (qoldiq eng eski hisobdan yopiladi; har hisob o'z yoshi bilan; imtiyozli kunlar hisobga olinadi) |
| Qarz qoldig'i, qisman to'lov tarixi, eski qarz tafsiloti | IMPLEMENTED (qarzdor kartochkasi) |
| Ommaviy SMS/Telegram eslatma | IMPLEMENTED (mavjud `MessageLog` va yetkazish; hisob-kitob → tasdiqlash) |
| Takror eslatmadan himoya | IMPLEMENTED (kunlik `dedupeKey` + sozlanuvchi "yaqinda yuborilgan" muddati, standart 3 kun) |
| Buzilgan va'da / bog'lanish vaqti kelganlar | IMPLEMENTED (ro'yxat filtrlari va hisoblagichlar; holat avtomatik o'zgarmaydi) |

### Phase 7 — Savdo CRM va lidlar
| Imkoniyat | Belgi (Phase 7 dan oldin → keyin) |
| --- | --- |
| Sozlanadigan bosqichlar | MISSING (5 ta qattiq kodlangan) → IMPLEMENTED (`lead_stages`; har bosqich 5 ta eski turdan biriga bog'langan, `Lead.status` shuning nusxasi: KPI, dashboard, xabarlar, AI o'zgarmadi) |
| Maxsus manbalar | MISSING → IMPLEMENTED (`lead_sources`; eski `Lead.source` enum saqlangan) |
| Kanban sudrab-tashlash | MISSING (faqat select) → IMPLEMENTED (HTML5 drag-drop + klaviatura/mobil uchun select) |
| Lid kartasi, mas'ul menejer, teglar, eslatma | MISSING → IMPLEMENTED |
| Faoliyat tarixi (timeline) | MISSING → IMPLEMENTED (`lead_activities`, faqat qo'shiladi) |
| Takror aniqlash | PARTIALLY (oddiy tekshiruv, parallelda yorilardi) → IMPLEMENTED (oxirgi 9 raqam + advisory lock) |
| Rad etish sabablari | MISSING → IMPLEMENTED (`lead_lost_reasons`; kanban/stageId bilan sabab majburiy, eski `status` mijozi uchun majburiy emas) |
| Arxiv va tiklash | MISSING (qattiq o'chirish) → IMPLEMENTED (eski DELETE endi arxivlaydi; to'liq o'chirish `?hard=1` faqat arxivdagi uchun) |
| O'quvchiga aylantirish | MISSING → IMPLEMENTED (parol bir marta, kod, parallelda ham bitta o'quvchi) |
| Marketing atributsiyasi | MISSING → IMPLEMENTED (UTM, manba/kampaniya/voronka/sabab hisoboti) |
| Ommaviy lid formalari, qabul API'si | MISSING → IMPLEMENTED (`docs/LEAD_API.md`) |
| Sinov darsiga yozish | PARTIALLY (faqat bosqich) → minimal (`trialAt`; davomat/natija Phase 8) |

### Phase 8 — Sinov darslari (Phase 7 dan keyin ham asosan qoldi)
| Imkoniyat | Belgi |
| --- | --- |
| Lid ro'yxati, holatlar (NEW/CONTACTED/TRIAL/ENROLLED/LOST), manbalar | PARTIALLY (qat'iy enum, sozlanmaydi) |
| Maxsus bosqich/manba, Kanban (drag-drop), teg, eslatma, timeline | MISSING |
| Takror lidni aniqlash | REQUIRES VERIFICATION |
| Yo'qotish sababi, arxiv, UTM, ommaviy forma, qabul API | MISSING |
| Sinov dars moduli, konversiya | MISSING (faqat `TRIAL` holati) |
| AI agent (Telegram/Instagram/Facebook) | IMPLEMENTED (takrorlanmaydi) |

### Phase 9–10 — Tahlil va hisobotlar
| Imkoniyat | Belgi |
| --- | --- |
| Rolga xos bosh sahifalar | PARTIALLY (5 ta dashboard komponenti + admin bosh sahifa) |
| Yorliqlar (Umumiy/Moliya/Savdo/Ta'lim/Jadval/Xodimlar), metrika ta'rifi, oldingi davr, drill-down, filial filtri | MISSING |
| Excel eksport: o'quvchi, o'qituvchi, ota-ona, lid, moliya, davomat | PARTIALLY |
| 24 hisobot turi, bosib chiqarish | MISSING |

### Phase 11–12 — Imtihon, vazifalar
| Imkoniyat | Belgi |
| --- | --- |
| Onlayn test (bo'limlar, urinishlar, avto baho) | IMPLEMENTED |
| Oflayn ko'p mezonli imtihon, vazn, reyting, Excel baho import/eksport, ota-onaga xabar | MISSING |
| Xodim vazifalari (Kanban, takroriy, izoh, fayl, KPI) | MISSING (`DirectorOrder`/`KpiRecord` boshqa vazifa) |

### Phase 13–16 — Mini App, o'yinlashtirish, kutubxona, hujjatlar
| Imkoniyat | Belgi |
| --- | --- |
| Telegram Mini App (initData tekshiruvi) | MISSING (bot bor, WebApp yo'q) |
| Ballar, tangalar, reyting, nishonlar, sovg'a do'koni | MISSING |
| Kutubxona (katalog, nusxa, qarz berish, QR) | MISSING |
| Hujjat generatori (58mm/80mm/A5/A4/PDF, QR, ketma-ket raqam) | PARTIALLY (faqat 80mm chek, ketma-ket raqam bor) |

### Phase 17–19 — Arxiv/sozlamalar, aloqa, UI/UX
| Imkoniyat | Belgi |
| --- | --- |
| Markaziy arxiv, maxsus maydonlar, sabablar ro'yxati, saqlash paneli | MISSING |
| Faollik tarixi | IMPLEMENTED (`AuditLog`) |
| Integratsiya holati, xabar monitoringi | PARTIALLY |
| Trigger/shablon/SMS hisoblagich/takror himoyasi/sinov rejimi | IMPLEMENTED |
| Yetkazish holati, qayta urinish, jim soatlar | PARTIALLY / MISSING |
| Yon panel guruhlari, Ctrl+K, breadcrumb, ommaviy amallar | MISSING (yon panel ~20 elementli tekis ro'yxat) |
| Skeleton, yorug'/qorong'i rejim | IMPLEMENTED |
| Mobil, kirish imkoniyati | PARTIALLY |

### Phase 20 — Test va yetkazib berish
Mavjud: 21 test fayli, 214 sof-mantiq testi. Yo'q: DB bilan integratsiya testlari, tenantlar o'rtasida ajratish testlari, parallellik (concurrency) testlari. Bular har bosqichda izolyatsiyalangan bazada qo'shiladi.

## 6. Sxema ehtiyojlari (faqat qo'shimcha)

Phase 1: `PriceChange` (narx o'zgarishi tarixi). Phase 2: `PaymentRefund`, `Payment` ga nullable `createdById`, `purpose`, `methodLabel`, `discountReason`, `idempotencyKey` (UNIQUE nullable), `voidedAt/By/Reason`; `PaymentMethod` enumiga `UZUM`, `OTHER`. Keyingi bosqichlar jadvallari tegishli bosqichda qo'shiladi. Hech bir mavjud ustun o'chirilmaydi yoki turi o'zgartirilmaydi.
