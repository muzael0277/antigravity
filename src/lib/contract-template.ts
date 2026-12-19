/**
 * Shartnoma matni: shablon, {{o'rinbosar}}lar va ketma-ket raqam (SH-2026-0001).
 * Hujjat saqlanganda matn `student_documents.content` ga NUSXA sifatida yoziladi: keyin o'quvchi yoki
 * narx o'zgarsa ham, imzolangan hujjat o'zgarmaydi. Testlar: contract-template.test.ts.
 *
 * Bu standart shablon; markaz o'z shartnomasiga mos matnni hujjatni saqlashdan oldin tahrirlaydi.
 * (Sozlanadigan shablonlar keyingi bosqichda — hujjat generatori — shu jadval ustiga quriladi.)
 */

export const CONTRACT_PLACEHOLDERS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'contractNumber', label: 'Shartnoma raqami' },
  { key: 'date', label: 'Shartnoma sanasi' },
  { key: 'centerName', label: 'Markaz nomi' },
  { key: 'centerAddress', label: 'Markaz manzili' },
  { key: 'centerPhone', label: 'Markaz telefoni' },
  { key: 'studentName', label: "O'quvchining ismi" },
  { key: 'studentCode', label: "O'quvchi ID'si" },
  { key: 'studentBirthDate', label: "Tug'ilgan sana" },
  { key: 'studentPhone', label: "O'quvchi telefoni" },
  { key: 'studentAddress', label: "O'quvchi manzili" },
  { key: 'payerName', label: "Buyurtmachi (ota-ona yoki o'quvchining o'zi)" },
  { key: 'payerPhone', label: 'Buyurtmachi telefoni' },
  { key: 'groupsList', label: "Guruhlar, jadval va oylik narx ro'yxati" },
];

export const DEFAULT_CONTRACT_TITLE = "Ta'lim xizmatlari ko'rsatish shartnomasi";

export const DEFAULT_CONTRACT_TEMPLATE = `TA'LIM XIZMATLARI KO'RSATISH SHARTNOMASI № {{contractNumber}}

Sana: {{date}}

{{centerName}} (keyingi o'rinlarda "Markaz") bir tomondan va {{payerName}} (keyingi o'rinlarda "Buyurtmachi") ikkinchi tomondan, {{studentName}} (ID: {{studentCode}}, tug'ilgan sana: {{studentBirthDate}}) (keyingi o'rinlarda "O'quvchi") ning ta'lim olishi uchun quyidagi shartnomani tuzdilar.

1. SHARTNOMA PREDMETI
1.1. Markaz O'quvchiga quyidagi guruhlarda ta'lim xizmatini ko'rsatadi:
{{groupsList}}
1.2. Buyurtmachi ko'rsatilgan xizmat uchun to'lovni shartnomada belgilangan tartibda amalga oshiradi.

2. TO'LOV TARTIBI
2.1. Ta'lim narxi yuqorida ko'rsatilgan miqdorda belgilanadi. Narx o'zgarsa, Markaz Buyurtmachini oldindan xabardor qiladi.
2.2. To'lov Markazning kassasida yoki Markaz qabul qiladigan to'lov usullari orqali amalga oshiriladi. Har bir to'lov uchun chek beriladi.
2.3. Qarzdorlik, muzlatish va guruhdan chiqish holatlarida hisob-kitob Markazning amaldagi qoidalariga muvofiq yuritiladi.

3. TOMONLARNING MAJBURIYATLARI
3.1. Markaz dars jadvaliga rioya qilishga va ta'limni belgilangan dastur bo'yicha o'tkazishga majbur.
3.2. O'quvchi Markazning ichki tartib qoidalariga rioya qiladi, darslarga o'z vaqtida keladi va uy vazifalarini bajaradi.
3.3. Buyurtmachi to'lovlarni o'z vaqtida amalga oshiradi va aloqa ma'lumotlari o'zgarganda Markazga xabar beradi.

4. YAKUNIY QOIDALAR
4.1. Shartnoma imzolangan kundan kuchga kiradi va O'quvchi Markazda ta'lim olayotgan davr mobaynida amal qiladi.
4.2. Shartnoma tomonlarning kelishuvi bilan yoki bir tomonning yozma ogohlantirishi bilan bekor qilinishi mumkin.
4.3. Nizolar muzokaralar yo'li bilan, kelisha olmasa amaldagi qonunchilikka muvofiq hal qilinadi.

TOMONLAR REKVIZITLARI

Markaz: {{centerName}}
Manzil: {{centerAddress}}
Telefon: {{centerPhone}}
Imzo: ____________________

Buyurtmachi: {{payerName}}
Telefon: {{payerPhone}}
Imzo: ____________________
`;

export interface RenderResult {
  text: string;
  /** Qiymati berilmagan (bo'sh qolgan) o'rinbosarlar */
  missing: string[];
}

const TOKEN = /\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g;

/**
 * `{{kalit}}` o'rinbosarlarini qiymatlar bilan almashtiradi. Bir martalik almashtirish: qiymat ichidagi
 * `{{...}}` qayta ishlanmaydi. Qiymati yo'q yoki bo'sh o'rinbosar bo'sh qoladi va `missing`ga yoziladi.
 */
export function renderTemplate(template: string, vars: Record<string, string | undefined>): RenderResult {
  const missing = new Set<string>();
  const text = template.replace(TOKEN, (_all, key: string) => {
    const v = vars[key];
    if (v === undefined || v === '') {
      missing.add(key);
      return '';
    }
    return v;
  });
  return { text, missing: [...missing] };
}

/** Matndagi ma'lum bo'lmagan o'rinbosarlar (imlo xatosini ushlash uchun) */
export function unknownPlaceholders(template: string): string[] {
  const known = new Set(CONTRACT_PLACEHOLDERS.map((p) => p.key));
  const out = new Set<string>();
  for (const m of template.matchAll(TOKEN)) if (!known.has(m[1])) out.add(m[1]);
  return [...out];
}

// ---------------------------------------------------------------------------
// Ketma-ket raqam
// ---------------------------------------------------------------------------

export const CONTRACT_NUMBER_TOKEN = '{{contractNumber}}';

export function formatContractNumber(year: number, seq: number): string {
  return `SH-${year}-${String(seq).padStart(4, '0')}`;
}

/** Yilning keyingi tartib raqami: shu yildagi mavjud raqamlarning eng kattasi + 1 */
export function nextContractSeq(existingNumbers: ReadonlyArray<string | null | undefined>, year: number): number {
  const re = new RegExp(`^SH-${year}-(\\d{4,})$`);
  let max = 0;
  for (const n of existingNumbers) {
    const m = n ? re.exec(n) : null;
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max + 1;
}

/** Saqlash paytida shartnoma raqami matndagi maxsus belgiga yoziladi (boshqa `{{...}}` ga tegilmaydi) */
export function stampContractNumber(content: string, number: string): string {
  return content.split(CONTRACT_NUMBER_TOKEN).join(number);
}
