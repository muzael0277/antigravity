# Ishlab chiqish

## Tuzilma

- `src/app` — sahifalar va API (App Router). Middleware: `src/proxy.ts`.
- `src/lib` — biznes mantiq. `*-core.ts` fayllari bazaga bog'liq emas va `npm test` bilan sinaladi (`@/` importisiz).
- `src/components` — interfeys. Umumiy komponentlar `src/components/ui`.
- `prisma/schema.prisma` — baza sxemasi.

## Qoidalar

- Har bir so'rov joriy foydalanuvchining `centerId` si bo'yicha cheklanadi. Mijozdan kelgan `centerId` ga ishonilmaydi.
- Sxema o'zgarishlari faqat qo'shimcha bo'ladi. Deploy paytida `prisma db push` ishlaydi, `--accept-data-loss` ishlatilmaydi.
- `route.ts` faqat HTTP metodlarini eksport qiladi.
- Pul butun so'mda saqlanadi, sanalar Toshkent vaqti bo'yicha. Moliya qoidalari: [FINANCE_RULES.md](./FINANCE_RULES.md).
- Next.js 16 eski versiyalardan farq qiladi: API ishlatishdan oldin `node_modules/next/dist/docs/` ni tekshiring.

## Dizayn tizimi

Rang tokenlari `src/app/globals.css` da (yorug' va qorong'i mavzu). Xom Tailwind ranglari o'rniga
`bg-surface`, `text-fg`, `text-muted`, `border-border` va `primary` / `success` / `warning` / `danger` /
`info` oilalarini ishlating. Yangi sahifa menyuga `DashboardShell.tsx` orqali qo'shiladi (`NAV_GROUPS`).

## Tekshirish

```bash
npm test
npx tsc --noEmit
npx eslint src scripts
npm run build
```

HTTP testlari `scripts/integration/` da. Ular alohida test bazasi va ishlab turgan server talab qiladi;
ishga tushirish buyrug'i har bir fayl boshida yozilgan. Production bazasida ishlatmang.
