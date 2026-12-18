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
