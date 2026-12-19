# Lid qabul qilish API'si (EXXO CRM)

Tashqi sayt, reklama formasi (Tilda, Google Forms webhook, Zapier, Make…) yoki bot orqali CRM'ga lid yuborish.
Faqat **server-server** chaqiruv uchun mo'ljallangan: kalitni brauzer kodiga qo'ymang (brauzerdan yuborish uchun ommaviy forma `/f/<manzil>` ishlatiladi).

## Kalit yaratish
CRM → Lidlar → **Sozlamalar** → **API kalitlar** (faqat markaz administratori, `settings:edit`). Kalit **faqat yaratilganda bir marta** ko'rsatiladi; bazada faqat SHA-256 xeshi saqlanadi. Yo'qotilsa, yangisini yarating, eskisini bekor qiling. Kalit markazga (ixtiyoriy ravishda filial va manbaga) bog'lanadi.

## So'rov
```
POST /api/public/leads
Authorization: Bearer exxo_lk_...
Content-Type: application/json
```
```json
{
  "fullName": "Ali Valiyev",
  "phone": "+998 90 123 45 67",
  "courseName": "IELTS",
  "branchName": "Asosiy",
  "preferredTime": "kechqurun",
  "comment": "Ikki oydan keyin imtihon",
  "utm_source": "instagram",
  "utm_medium": "cpc",
  "utm_campaign": "yoz2026",
  "utm_content": "reel1",
  "utm_term": "ielts",
  "referrer": "https://example.com/landing",
  "customFields": { "yosh": 17, "daraja": "B1" }
}
```
Majburiy: `fullName` (yoki `name`), `phone`. Qolgani ixtiyoriy. `customFields`: ko'pi bilan 10 ta, kalit `[A-Za-z][A-Za-z0-9_]{0,39}`, qiymat matn (≤200) yoki son. Markaz so'rovdagi `centerId` dan **emas**, faqat kalitdan aniqlanadi.

## Javoblar
| Kod | Ma'nosi |
| --- | --- |
| `201` `{ "ok": true, "duplicate": false, "id": "..." }` | Yangi lid yaratildi |
| `200` `{ "ok": true, "duplicate": true }` | Shu telefon (oxirgi 9 raqam) bilan lid allaqachon bor: ikkinchisi yaratilmaydi, mavjud lid tarixiga "takroriy so'rov" yoziladi. Mavjud lid haqida hech narsa qaytmaydi |
| `400` | Tekshiruv xatosi (ism/telefon yo'q yoki noto'g'ri, maxsus maydon noto'g'ri) |
| `401` | Kalit yo'q, noto'g'ri yoki bekor qilingan |
| `403` | Kalitda `leads:create` ruxsati yo'q |
| `429` | Tezlik chegarasi oshdi (`Retry-After` sarlavhasi bor) |

## Himoya
- **Tezlik chegarasi:** har kalit uchun daqiqasiga `rateLimitPerMin` (1–600, standart 60), bazaga yoziladi (bir nechta server nusxasida ham to'g'ri).
- **Takrordan himoya:** bir markazda bir telefon uchun parallel so'rovlar ham bitta lid beradi (tranzaksiya darajasidagi qulf).
- **Kalit boshqaruvi:** bekor qilingan kalit darhol ishlamaydi; oxirgi ishlatilgan vaqt saqlanadi.
- Telefon `+998XXXXXXXXX` ko'rinishiga keltiriladi (`+998`, `998`, `8`, bo'shliq/tire farqi hisobga olinmaydi).

## Ommaviy forma (brauzer uchun)
`/f/<manzil>` — kirish talab qilinmaydi. Sozlanadi: sarlavha, tavsif, standart maydonlar (kurs, filial, qulay vaqt, izoh: ko'rsatilmaydi/ixtiyoriy/majburiy), 8 tagacha maxsus maydon (matn/son/ro'yxat), manba, filial, rahmat matni. UTM va referrer havoladan avtomatik olinadi: `https://crm.exxo.uz/f/<manzil>?utm_source=instagram&utm_campaign=yoz2026`. Himoya: IP + forma bo'yicha 10 daqiqada 8 yuborish, ko'rinmas bot tuzog'i maydoni, takror yuborilganda bir xil javob (telefon mavjudligi oshkor qilinmaydi).

## Ijtimoiy tarmoqlar
Telegram/Instagram/Facebook AI agenti (mavjud) lid yaratmaydi va bu bosqichda o'zgartirilmagan. Ulardan lid olish uchun manba sifatida shu API'ni (masalan, bot yoki Zapier orqali) ishlating.
