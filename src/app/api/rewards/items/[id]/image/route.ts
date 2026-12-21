import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { deleteCenterUpload, readCenterUpload, saveCenterUpload, UploadError } from '@/lib/uploads';
import { fail, guarded, requireGamify } from '@/lib/gamify-http';

const MAX = 2 * 1024 * 1024;

/** Rasm turini fayl boshidagi baytlardan aniqlaydi (SVG va boshqalar rad etiladi) */
function sniffImage(b: Buffer): string | null {
  if (b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (b.length > 6 && (b.subarray(0, 6).toString() === 'GIF87a' || b.subarray(0, 6).toString() === 'GIF89a')) return 'image/gif';
  return null;
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    const item = await prisma.rewardItem.findFirst({ where: { id, centerId: a.g.centerId }, select: { imagePath: true } });
    if (!item?.imagePath) return fail('Rasm yo‘q', 404);
    const buf = await readCenterUpload(a.g.centerId, item.imagePath).catch(() => null);
    const type = buf ? sniffImage(buf) : null;
    if (!buf || !type) return fail('Rasm yo‘q', 404);
    return new NextResponse(new Uint8Array(buf), { headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=300' } });
  });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    if (!a.g.manage) return fail("Huquq yo'q", 403);
    const item = await prisma.rewardItem.findFirst({ where: { id, centerId: a.g.centerId }, select: { imagePath: true } });
    if (!item) return fail("Sovg'a topilmadi", 404);
    const file = (await req.formData().catch(() => null))?.get('file');
    if (!(file instanceof File) || file.size === 0) return fail('Rasmni tanlang', 400);
    if (file.size > MAX) return fail('Rasm hajmi 2 MB dan oshmasin', 400);
    if (!sniffImage(Buffer.from(await file.arrayBuffer()))) return fail('Faqat PNG, JPEG, WEBP yoki GIF rasm', 400);
    try {
      const up = await saveCenterUpload(a.g.centerId, file);
      await prisma.rewardItem.update({ where: { id }, data: { imagePath: up.filePath } });
      await deleteCenterUpload(a.g.centerId, item.imagePath);
      return NextResponse.json({ ok: true });
    } catch (e) {
      if (e instanceof UploadError) return fail('Rasmni saqlab bo‘lmadi', 400);
      throw e;
    }
  });
}
