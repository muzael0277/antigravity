# Deploy

`main` ga qo'shilgan o'zgarish Vercel'da production'ga chiqadi.

## Oldin tekshiring

- `DATABASE_URL`, `JWT_SECRET` (32+ belgi), `CRON_SECRET`, `APP_URL` o'rnatilgan.
- Preview muhitiga alohida baza berilgan (production bazasi emas). Sxema u yerda faqat `PREVIEW_DB_PUSH=1` bilan yangilanadi.
- `ENCRYPTION_KEY` (32+ belgi) o'rnatilgan.
- Eski `123456` parollar tekshirilgan: `node scripts/reset-default-passwords.mjs` (avval `--apply` siz).

## Orqaga qaytarish

Vercel'da oldingi deployment'ni "Promote" qiling yoki merge commit'ini `git revert -m 1` bilan qaytaring.
Sxema faqat qo'shimcha bo'lgani uchun eski kod yangi ustunlar bilan ishlaydi. Istisnolar:

- `PaymentMethod` ga `UZUM` va `OTHER` qo'shilgan. Shu usuldagi to'lov bo'lsa, eski kod xato beradi.
- Davriy hisob-kitob yangi ustunlarga bog'liq, eski kodda ishlamaydi.

## Ma'lum cheklovlar

- SMS (Eskiz) va Telegram yetkazish haqiqiy hisoblarda sinalmagan.
- Jim soatlar 08:00–12:00 (Toshkent) ni to'liq qamrasa, navbat kunlik cron bilan yuborilmaydi (3 kundan keyin eskiradi).
