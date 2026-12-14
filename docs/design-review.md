# Dizayn ko'rigi (6-bosqich)

Sana: 2026-12-14. Ko'rik koddan va `next start` qaytargan HTML'dan qilindi (brauzer va skrinshot yo'q).
Ko'rilgan ekranlar: dashboard (5 ta rol), Lidlar, Foydalanuvchilar va o'quvchi profili
(`/dashboard/users/[id]`), Guruhlar, Davomat, Moliya, Qarzdorlar, Ish haqi, Xabarlar, Vazifalar va
onlayn testlar (ExamBuilder/ExamTaker/ExamResults), KPI, Buyruqlar, Chat, Sozlamalar,
o'quvchi/ota-ona portali, Kurslar, Filiallar, AI chat, kirish/ro'yxatdan o'tish/landing.

## Topilgan muammolar

1. **Ranglar tizimi yo'q.** 47 faylda ~2000 ta xom Tailwind rang klassi (`slate`, `blue`, `indigo`,
   `emerald`, `rose`, `red`, `amber`, `sky`...). Asosiy rang sifatida ko'k va indigo aralash; bitta
   ma'no uchun `red`/`rose`, `emerald`/`green` aralash. Qorong'i mavzu yo'q.
2. **Kontrast.** `text-slate-400` (oq fonda 2.56:1) ~140 joyda oddiy matn, izoh va placeholder uchun.
   Oq matn `emerald-600` (3.77:1), `sky-500` (2.77:1), `amber-600` (3.19:1) tugmalarida. Dashboard
   bannerlarida oq matn `cyan-600`/`emerald-600`/`teal-600` gradientida (~3.7:1). Kiritish maydoni
   chegarasi `slate-200` (1.23:1, WCAG 1.4.11 talabi 3:1).
3. **Sahifa sarlavhalari** uch xil: ikonka bilan, ikonkasiz (Kurslar, AI chat), ikonka ranglari har xil
   (ko'k, qizil, yashil); o'quvchi profilida holat ko'rinmaydi.
4. **KPI kartochkalari** to'rt xil belgilash bilan: qiymat o'lchami `lg`/`xl`/`2xl`/`3xl`, ikonka goh
   yorliqda, goh qiymat yonida; Ish haqi va Lidlar kartochkalari boshqacha.
5. **Yorliqlar (tabs)** uch xil: Moliyada har yorliq o'z rangida (ko'k/sariq/qora), Xabarlarda
   segment, Ish haqida tagiga chiziq. `role="tab"` va klaviatura (←/→) yo'q.
6. **Jadvallar:** sarlavha qatori 6 xil uslubda, `th` da `scope` yo'q. Bo'sh holat 20 dan ortiq joyda
   oddiy kulrang matn ("Bo'sh", "... yo'q.", "... mavjud emas") — har biri boshqacha.
7. **Tugmalar:** asosiy amal goh ko'k, goh qora (`slate-900`: Moliya, Qarzdorlar, Guruhlar), goh
   yashil; balandlik `py-1.5`/`py-2`/`py-2.5` aralash.
8. **Formalar:** ~130 ta `input`/`select`/`textarea` dasturiy yorliqsiz (faqat placeholder yoki
   `htmlFor`siz label): kirish, ro'yxatdan o'tish, markaz yaratish, Lidlar, Moliya, Guruhlar, Kurslar,
   test konstruktori va boshqalar. Fokus uslubi har xil; `outline-none` klaviatura fokusini yashiradi.
9. **Modal:** Esc ishlaydi, fokus qaytadi, lekin fokus oyna ichida ushlanmaydi (Tab tashqariga chiqadi).
   Effekt `onClose` ga bog'liq edi: ota komponent inline `onClose` bilan qayta chizilsa, effekt qayta
   ishlab, fokusni birinchi maydonga qaytarishi mumkin edi.
10. **Qobiq (sidebar/header):** menyu va yopish tugmalari faqat ikonka, `aria-label` yo'q; faol
    bo'limda `aria-current` yo'q; `/dashboard/users/[id]` da "Foydalanuvchilar" faol ko'rinmaydi;
    telefon menyusi Esc bilan yopilmaydi; "asosiy qismga o'tish" havolasi yo'q.
11. **Faqat ikonkali tugmalar** `aria-label`siz: chatda faylni olib tashlash, Excel oynasini yopish,
    AI yordamchini yopish va yuborish.
12. **Yuklanish holatlari:** barcha `loading.tsx` bir xil umumiy skelet; skelet rangi qattiq yozilgan
    (qorong'i fonda oq chiziq bo'lardi).
13. **Telefon:** jadvallar asosan `overflow-x-auto` ichida (yaxshi), kanban va formalar ustma-ust
    tushadi. Header'da markaz nomi faqat ochiladigan menyuda ko'rinardi.

## Nima qilindi

- **Tokenlar** (`src/app/globals.css`): neytral sirtlar, matn, asosiy rang va 4 ta holat rangi
  (solid / ink / soft / line), fokus halqasi, overlay, soya, radius; yorug' va qorong'i qiymatlar.
  Tailwind 4 `@theme inline` orqali `bg-surface`, `text-fg`, `text-muted`, `bg-primary`,
  `text-danger-ink`, `bg-success-soft`... klasslari.
- **Kodmod:** barcha xom rang klasslari tokenlarga almashtirildi (indigo → primary, rose/red → danger,
  emerald → success, amber → warning, sky → info, slate → neytral). Faqat banner gradientlari va
  ular ustidagi oq/och matn xom qoldi (ular ikkala mavzuda ham to'q).
- **Umumiy komponentlar** (`src/components/ui/`): `Button` (+`buttonClass`), `Card`/`CardHeader`,
  `Badge`/`StatusPill`, `Field`/`Input`/`Select`/`Textarea`/`inputClass`, `SearchInput`/`FilterBar`,
  `PageHeader`/`PageTitle`, `StatCard`/`StatGrid`, `Tabs`, `Table`/`THead`/`TH`/`TD`/`TableEmpty`/
  `TableLoading`, `Skeleton`/`PageSkeleton`, `EmptyState`, `ThemeToggle`; `Modal`, `FormModal`,
  `ConfirmDialog` shu tizimga o'tkazildi.
- **Mavzu:** header'da (va kirish sahifalarida) yorug' → qorong'i → tizim almashtirgichi,
  `localStorage` (`lxcrm-theme`), `<head>` dagi skript birinchi chizishdan oldin `data-theme` qo'yadi.
- **Ekranlar:** barcha bo'limlarda bir xil sarlavha (`PageTitle`), dashboard/moliya/qarzdorlar/ish haqi/
  lidlarda `StatCard`, uchta yorliq to'plami `Tabs` ga, 25 ta bo'sh holat `EmptyState`/`TableEmpty`
  ga, jadval sarlavhalari bitta uslubda, sahifa skeletlari yangilandi, qora tugmalar asosiy rangga.
- **A11y:** 120+ maydonga yorliq (`aria-label` yoki `htmlFor`/`id`), barcha fokuslanadigan
  elementlarda ko'rinadigan fokus halqasi, maydon chegarasi ≥3:1, `th scope="col"`, xato bloklarida
  `role="alert"`, modalda fokus tuzog'i, menyuda `aria-current`, Esc, skip-link, ikonkali tugmalarga
  `aria-label`.

## Kontrast jadvali (WCAG 2.1, hisoblangan)

Matn uchun talab 4.5:1, UI chegara/halqa uchun 3:1. Hisob: `globals.css` dagi qiymatlardan.

| Juftlik (matn / fon) | Qayerda | Yorug' | Qorong'i | Talab |
|---|---|---|---|---|
| `fg` / `surface` | Asosiy matn | 17.85 (#0f172a / #ffffff) | 14.75 (#e8edf5 / #111a2e) | 4.5:1 ✓ |
| `fg` / `canvas` | Asosiy matn (fon) | 16.65 (#0f172a / #f5f7fb) | 16.02 (#e8edf5 / #0b1120) | 4.5:1 ✓ |
| `fg-2` / `surface` | Ikkinchi darajali matn | 7.58 (#475569 / #ffffff) | 9.85 (#b9c4d6 / #111a2e) | 4.5:1 ✓ |
| `fg-2` / `surface-3` | Ikkinchi darajali matn (kulrang fon) | 6.92 (#475569 / #f1f5f9) | 8.43 (#b9c4d6 / #1b2742) | 4.5:1 ✓ |
| `muted` / `surface` | Izoh matni | 5.74 (#5b6779 / #ffffff) | 6.70 (#93a2ba / #111a2e) | 4.5:1 ✓ |
| `muted` / `surface-2` | Izoh (jadval sarlavhasi) | 5.48 (#5b6779 / #f8fafc) | 6.27 (#93a2ba / #152038) | 4.5:1 ✓ |
| `muted` / `surface-3` | Izoh (kulrang fon) | 5.24 (#5b6779 / #f1f5f9) | 5.74 (#93a2ba / #1b2742) | 4.5:1 ✓ |
| `muted` / `canvas` | Izoh (sahifa foni) | 5.35 (#5b6779 / #f5f7fb) | 7.28 (#93a2ba / #0b1120) | 4.5:1 ✓ |
| `surface` / `fg` | Teskari (tanlangan segment) | 17.85 (#ffffff / #0f172a) | 14.75 (#111a2e / #e8edf5) | 4.5:1 ✓ |
| `white` / `primary` | Asosiy tugma | 5.17 (#ffffff / #2563eb) | 5.17 (#ffffff / #2f66dd) | 4.5:1 ✓ |
| `white` / `primary-hover` | Asosiy tugma (hover) | 6.70 (#ffffff / #1d4ed8) | 6.34 (#ffffff / #2557cc) | 4.5:1 ✓ |
| `primary-ink` / `surface` | Havola / faol matn | 6.70 (#1d4ed8 / #ffffff) | 8.34 (#8db4ff / #111a2e) | 4.5:1 ✓ |
| `primary-ink` / `primary-soft` | Faol menyu, yorliq | 6.16 (#1d4ed8 / #eff6ff) | 6.85 (#8db4ff / #172a4d) | 4.5:1 ✓ |
| `white` / `success` | Yashil tugma | 5.48 (#ffffff / #047857) | 5.31 (#ffffff / #0f7a5a) | 4.5:1 ✓ |
| `success-ink` / `surface` | Yashil matn | 5.48 (#047857 / #ffffff) | 9.45 (#5fd4a4 / #111a2e) | 4.5:1 ✓ |
| `success-ink` / `success-soft` | Yashil yorliq | 5.21 (#047857 / #ecfdf5) | 7.96 (#5fd4a4 / #0e2e26) | 4.5:1 ✓ |
| `white` / `warning` | Sariq tugma | 5.02 (#ffffff / #b45309) | 5.08 (#ffffff / #a85a0c) | 4.5:1 ✓ |
| `warning-ink` / `surface` | Sariq matn | 5.02 (#b45309 / #ffffff) | 9.92 (#f6b95c / #111a2e) | 4.5:1 ✓ |
| `warning-ink` / `warning-soft` | Sariq yorliq | 4.84 (#b45309 / #fffbeb) | 8.59 (#f6b95c / #33240c) | 4.5:1 ✓ |
| `white` / `danger` | Qizil tugma | 4.83 (#ffffff / #dc2626) | 4.94 (#ffffff / #d42f2f) | 4.5:1 ✓ |
| `danger-ink` / `surface` | Qizil matn | 6.47 (#b91c1c / #ffffff) | 7.64 (#ff8a8a / #111a2e) | 4.5:1 ✓ |
| `danger-ink` / `danger-soft` | Qizil yorliq / xato | 5.91 (#b91c1c / #fef2f2) | 7.07 (#ff8a8a / #3a1619) | 4.5:1 ✓ |
| `white` / `info` | Moviy tugma | 5.93 (#ffffff / #0369a1) | 5.79 (#ffffff / #0a6aa6) | 4.5:1 ✓ |
| `info-ink` / `surface` | Moviy matn | 5.93 (#0369a1 / #ffffff) | 8.96 (#6cc4f5 / #111a2e) | 4.5:1 ✓ |
| `info-ink` / `info-soft` | Moviy yorliq | 5.57 (#0369a1 / #f0f9ff) | 7.67 (#6cc4f5 / #0d2a3d) | 4.5:1 ✓ |
| `ring` / `surface` | Fokus halqasi (UI, 3:1) | 5.17 (#2563eb / #ffffff) | 6.68 (#6aa0ff / #111a2e) | 3:1 ✓ |
| `input-border` / `surface` | Maydon chegarasi (UI, 3:1) | 3.15 (#8592a6 / #ffffff) | 3.09 (#56688a / #111a2e) | 3:1 ✓ |

Bannerlar (oq matn, gradient uchlari; ikkala mavzuda bir xil): `blue-600→indigo-600` va `indigo-600→blue-600` 5.17/6.29, `purple-600→indigo-600`
5.38/6.29, `cyan-700→blue-700` 5.36/6.70, `emerald-700→teal-700` 5.48/5.47, `slate-900→blue-950→indigo-950` 15.99 dan yuqori (ikki uchidagi qiymat).

## Qolgan ishlar / cheklovlar

- Skrinshot va brauzerda ko'rish qilinmadi (headless brauzer yo'q). Qorong'i mavzu koddan va
  kompilyatsiya qilingan CSS'dan tekshirildi; real qurilmada bir ko'rib chiqish kerak.
- Bo'limlardagi tugmalar hali ham inline klasslar (tokenlar bilan, ko'rinishi bir xil), `Button`
  komponentiga to'liq o'tkazilmagan; jadvallar `Table` komponentiga emas, faqat tokenlar va bir xil
  sarlavha uslubiga o'tkazildi. Yangi kod uchun komponentlardan foydalaning.
- Holat yorliqlari (Qarzdorlar, Xabarlar tarixi, AI chat) o'z rang xaritalarini saqlaydi (tokenlar bilan).
- Uzun jadvallar telefonda kartochkaga aylanmaydi, gorizontal aylanadi.
