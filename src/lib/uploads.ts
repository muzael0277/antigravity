import { readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '@/lib/prisma';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Fayllar bazada (stored_files jadvali) saqlanadi: Vercel'da disk vaqtinchalik
 * bo'lgani uchun /tmp ga yozilgan fayllar qayta ishga tushganda yo'qolardi.
 * Bazadagi fayl yo'li "db:<id>" ko'rinishida yoziladi. Eski (diskka yozilgan)
 * fayllar uchun disk yo'li hali ham o'qiladi.
 */
const DB_PREFIX = 'db:';
const LEGACY_UPLOAD_ROOT = process.env.VERCEL
  ? '/tmp/lxcrm_uploads'
  : path.join(process.cwd(), 'uploads');

export class UploadError extends Error {
  constructor(public code: 'FILE_TOO_LARGE' | 'NOT_FOUND' | 'INVALID_PATH') {
    super(code);
  }
}

export async function saveCenterUpload(
  centerId: string,
  file: File
): Promise<{
  fileName: string;
  filePath: string;
  fileSize: number;
  mimeType: string;
}> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new UploadError('FILE_TOO_LARGE');
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  const stored = await prisma.storedFile.create({
    data: { centerId, data: buffer, size: buffer.length },
    select: { id: true },
  });

  return {
    fileName: (file.name || 'fayl').slice(0, 200),
    filePath: `${DB_PREFIX}${stored.id}`,
    fileSize: file.size,
    mimeType: file.type || 'application/octet-stream',
  };
}

export async function readCenterUpload(centerId: string, relPath: string): Promise<Buffer> {
  if (relPath.startsWith(DB_PREFIX)) {
    const f = await prisma.storedFile.findFirst({
      where: { id: relPath.slice(DB_PREFIX.length), centerId },
      select: { data: true },
    });
    if (!f) throw new UploadError('NOT_FOUND');
    return Buffer.from(f.data);
  }
  const resolved = path.resolve(LEGACY_UPLOAD_ROOT, relPath);
  if (!resolved.startsWith(LEGACY_UPLOAD_ROOT + path.sep)) {
    throw new UploadError('INVALID_PATH');
  }
  try {
    return await readFile(resolved);
  } catch {
    throw new UploadError('NOT_FOUND');
  }
}

/** Fayl yozuvini o'chirish (xatolar e'tiborsiz qoldiriladi) */
export async function deleteCenterUpload(centerId: string, relPath: string | null | undefined) {
  if (!relPath) return;
  try {
    if (relPath.startsWith(DB_PREFIX)) {
      await prisma.storedFile.deleteMany({
        where: { id: relPath.slice(DB_PREFIX.length), centerId },
      });
      return;
    }
    const resolved = path.resolve(LEGACY_UPLOAD_ROOT, relPath);
    if (resolved.startsWith(LEGACY_UPLOAD_ROOT + path.sep)) await unlink(resolved);
  } catch {
    // e'tiborsiz
  }
}

/** Yuklangan faylni xavfsiz yuklab olish javobi sifatida qaytarish */
export function fileResponse(buf: Buffer, fileName: string, mimeType?: string | null) {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': mimeType || 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, no-store',
    },
  });
}

/** Fayl hajmi chegaradan oshganini tekshirish */
export function isTooLarge(err: unknown) {
  return err instanceof UploadError && err.code === 'FILE_TOO_LARGE';
}
