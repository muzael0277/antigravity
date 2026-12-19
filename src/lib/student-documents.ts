/**
 * O'quvchi hujjatlari: turlari, yuklanadigan faylni mazmuniga qarab aniqlash va nomni tekshirish.
 * Brauzer yuborgan `file.type` ga ishonilmaydi: fayl boshidagi baytlar va kengaytma mos kelishi shart.
 * Testlar: student-documents.test.ts.
 */
import { sniffImageMime } from './student-photo.ts';
import type { Parsed } from './student-profile.ts';

export const DOCUMENT_KINDS = ['CONTRACT', 'PASSPORT', 'CERTIFICATE', 'OTHER'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** Fayl sifatida yuklanadigan turlar (shartnoma matn sifatida yaratiladi) */
export const UPLOAD_KINDS = ['PASSPORT', 'CERTIFICATE', 'OTHER'] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

export const DOCUMENT_KIND_LABELS: Record<DocumentKind, string> = {
  CONTRACT: 'Shartnoma',
  PASSPORT: "Pasport yoki tug'ilganlik haqida guvohnoma",
  CERTIFICATE: "Sertifikat yoki ma'lumotnoma",
  OTHER: 'Boshqa hujjat',
};

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024; // umumiy yuklash chegarasi bilan bir xil
export const MAX_DOCUMENTS_PER_STUDENT = 100;
export const MIN_CONTRACT_CHARS = 50;
export const MAX_CONTRACT_CHARS = 30000;
export const MAX_DOCUMENT_TITLE = 150;

export const isUploadKind = (v: unknown): v is UploadKind =>
  typeof v === 'string' && (UPLOAD_KINDS as readonly string[]).includes(v);

const MIME_PDF = 'application/pdf';
const MIME_DOC = 'application/msword';
const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Aniqlangan tur uchun ruxsat etilgan kengaytmalar */
const EXTENSIONS: Record<string, readonly string[]> = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
  [MIME_PDF]: ['pdf'],
  [MIME_DOC]: ['doc'],
  [MIME_DOCX]: ['docx'],
};

const startsWith = (bytes: Uint8Array, signature: readonly number[]) =>
  bytes.length >= signature.length && signature.every((v, i) => bytes[i] === v);

/** Qabul qilinadigan hujjat turlari: rasm (JPG, PNG, WEBP), PDF, Word (DOC, DOCX). Boshqasi — null. */
export function sniffDocumentMime(bytes: Uint8Array): string | null {
  const image = sniffImageMime(bytes);
  if (image) return image;
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return MIME_PDF; // "%PDF-"
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return MIME_DOCX; // ZIP konteyner (docx)
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return MIME_DOC; // OLE2 (doc)
  return null;
}

export function fileExtension(fileName: string): string {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(fileName.trim());
  return m ? m[1].toLowerCase() : '';
}

/** Kengaytma aniqlangan turga mos bo'lishi shart: `.exe` nomli PDF yoki `.pdf` nomli ZIP o'tmaydi */
export function documentExtensionMatches(fileName: string, mime: string): boolean {
  return (EXTENSIONS[mime] ?? []).includes(fileExtension(fileName));
}

/** Fayl nomi: yo'l belgilari va boshqaruv belgilari olib tashlanadi, uzunligi cheklanadi */
export function safeFileName(raw: string, fallback = 'hujjat'): string {
  const base = raw.split(/[\\/]/).pop() ?? '';
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return cleaned || fallback;
}

export function parseDocumentTitle(raw: unknown, fallback: string): Parsed<string> {
  const fb = fallback.slice(0, MAX_DOCUMENT_TITLE);
  if (raw === undefined || raw === null) return { ok: true, data: fb };
  if (typeof raw !== 'string') return { ok: false, error: "Hujjat nomi matn bo'lishi kerak" };
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw)) {
    return { ok: false, error: "Hujjat nomida noto'g'ri belgilar bor" };
  }
  const t = raw.replace(/\s+/g, ' ').trim();
  if (!t) return { ok: true, data: fb };
  if (t.length > MAX_DOCUMENT_TITLE) {
    return { ok: false, error: `Hujjat nomi ${MAX_DOCUMENT_TITLE} belgidan oshmasin` };
  }
  return { ok: true, data: t };
}
