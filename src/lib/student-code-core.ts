/**
 * O'quvchi ID (masalan GL4821): markaz nomining bosh harflari + tasodifiy raqam.
 * Sof mantiq (bazasiz), testlar: student-code-core.test.ts
 *
 * Qoidalar:
 * - prefiks: markaz nomidagi so'zlarning bosh harflari (2-3 ta lotin harfi);
 *   bitta so'z bo'lsa, uning dastlabki 2 harfi. Kirill harflari lotinga o'giriladi.
 * - raqam: 4 xonali (1000-9999), tasodifiy. 4 xonali raqamlarning 90% band bo'lsa,
 *   yangi ID'lar 5 xonali bo'ladi (10000-99999) va hokazo.
 * - ID bir marta beriladi va o'zgarmaydi; o'chirilgan o'quvchining ID'si qayta berilmaydi
 *   (yozuv bazada qoladi, unique cheklov uni band qilib turadi).
 */

const CYR: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', ғ: 'g', д: 'd', е: 'e', ё: 'y', ж: 'j', з: 'z',
  и: 'i', й: 'y', к: 'k', қ: 'q', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ў: 'o', ф: 'f', х: 'x', ҳ: 'h', ц: 's', ч: 'c', ш: 's',
  щ: 's', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'y', я: 'y',
};

const STOP_WORDS = new Set(['va', 'and', 'the', 'of', 'llc', 'mchj', 'ooo', 'ntm', 'xk', 'oquv', 'markazi', 'markaz']);

export const DEFAULT_PREFIX = 'LX';

/** Markaz nomidan ID prefiksi: "Genius Land" -> "GL", "Ilm ziyo markazi" -> "IZ" */
export function centerInitials(name: string): string {
  const latin = Array.from(String(name || '').toLowerCase())
    .map((ch) => (ch in CYR ? CYR[ch] : ch))
    .join('')
    .replace(/[ʻʼ'`‘’]/g, '');
  const words = latin
    .split(/[^a-z0-9]+/)
    .map((w) => w.replace(/[^a-z]/g, ''))
    .filter(Boolean);
  const meaningful = words.filter((w) => !STOP_WORDS.has(w));
  const list = meaningful.length ? meaningful : words;
  if (!list.length) return DEFAULT_PREFIX;
  if (list.length === 1) {
    const w = list[0];
    return (w.length >= 2 ? w.slice(0, 2) : w + 'x').toUpperCase();
  }
  return list
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

/** Qidiruv so'rovini ID ko'rinishiga keltiradi: "gl 4821" -> "GL4821" */
export function normalizeCodeQuery(q: string): string {
  return String(q || '').toUpperCase().replace(/[\s-]+/g, '');
}

export function looksLikeStudentCode(q: string): boolean {
  return /^[A-Z]{1,3}\d{4,9}$/.test(normalizeCodeQuery(q));
}

/** Kerakli xonalar soni: shu uzunlikdagi raqamlar 90% band bo'lsa, bir xona oshadi */
export function codeDigits(used: Iterable<string>, prefix: string): number {
  const counts = new Map<number, number>();
  for (const c of used) {
    if (!c.startsWith(prefix)) continue;
    const num = c.slice(prefix.length);
    if (!/^\d+$/.test(num)) continue;
    counts.set(num.length, (counts.get(num.length) || 0) + 1);
  }
  let digits = 4;
  while (digits < 9) {
    const capacity = 9 * 10 ** (digits - 1);
    if ((counts.get(digits) || 0) < capacity * 0.9) break;
    digits++;
  }
  return digits;
}

/**
 * Band bo'lmagan tasodifiy ID tanlaydi. `used` — markazdagi barcha band ID'lar.
 * `random` testlar uchun almashtiriladi.
 */
export function pickStudentCode(
  prefix: string,
  used: Set<string>,
  random: () => number = Math.random
): string {
  const digits = codeDigits(used, prefix);
  const min = 10 ** (digits - 1);
  const span = 9 * min;
  for (let i = 0; i < 200; i++) {
    const code = prefix + String(min + Math.floor(random() * span));
    if (!used.has(code)) return code;
  }
  // Tasodif omad bermasa: birinchi bo'sh raqam (amalda deyarli bo'lmaydi)
  for (let n = min; n < min + span; n++) {
    const code = prefix + String(n);
    if (!used.has(code)) return code;
  }
  return prefix + String(min * 10);
}
