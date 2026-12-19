/**
 * O'quvchi surati: fayl mazmuni (birinchi baytlari) bo'yicha tur aniqlanadi. Brauzer yuborgan
 * `file.type` ga ishonilmaydi: rasm deb yuborilgan boshqa fayl (masalan HTML yoki SVG) saqlanmaydi.
 * Testlar: student-photo.test.ts.
 */

export const PHOTO_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type PhotoMime = (typeof PHOTO_MIMES)[number];

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB

export function sniffImageMime(bytes: Uint8Array): PhotoMime | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((v, i) => bytes[i] === v)) return 'image/png';
  // WEBP: "RIFF" <4 bayt uzunlik> "WEBP"
  const tag = (from: number, s: string) => [...s].every((ch, i) => bytes[from + i] === ch.charCodeAt(0));
  if (tag(0, 'RIFF') && tag(8, 'WEBP')) return 'image/webp';
  return null;
}
