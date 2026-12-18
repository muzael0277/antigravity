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

(har bosqich tugagach shu yerga qo'shiladi)
