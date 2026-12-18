# EXXO CRM — o'zgarishlar jurnali

Yangi yozuvlar tepaga qo'shiladi. Har bosqich alohida commit.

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
