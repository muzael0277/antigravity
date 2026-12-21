import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { getDocSettings } from '@/lib/document-service';
import { sniffImage } from '@/lib/image-sniff';
import { deleteCenterUpload, readCenterUpload, saveCenterUpload, UploadError } from '@/lib/uploads';
import { fail, guarded, requireDocs } from '@/lib/document-http';

const MAX = 1024 * 1024;

export async function GET() {
  return guarded(async () => {
    const a = await requireDocs();
    if ('res' in a) return a.res;
    const s = await getDocSettings(a.d.centerId);
    if (!s.logoPath) return fail('Logo yo‘q', 404);
    const buf = await readCenterUpload(a.d.centerId, s.logoPath).catch(() => null);
    const type = buf ? sniffImage(buf) : null;
    if (!buf || !type) return fail('Logo yo‘q', 404);
    return new NextResponse(new Uint8Array(buf), { headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=60' } });
  });
}

/** Logo (PNG/JPEG/WEBP/GIF, ≤1 MB; SVG rad etiladi) — `settings:edit` */
export async function POST(req: NextRequest) {
  return guarded(async () => {
    const a = await requireDocs();
    if ('res' in a) return a.res;
    if (!a.d.admin) return fail("Huquq yo'q", 403);
    const file = (await req.formData().catch(() => null))?.get('file');
    if (!(file instanceof File) || file.size === 0) return fail('Logoni tanlang', 400);
    if (file.size > MAX) return fail('Logo hajmi 1 MB dan oshmasin', 400);
    if (!sniffImage(Buffer.from(await file.arrayBuffer()))) return fail('Faqat PNG, JPEG, WEBP yoki GIF', 400);
    try {
      const cur = await getDocSettings(a.d.centerId);
      const up = await saveCenterUpload(a.d.centerId, file);
      await prisma.center.update({ where: { id: a.d.centerId }, data: { documentSettings: { logoPath: up.filePath, directorName: cur.directorName } } });
      await deleteCenterUpload(a.d.centerId, cur.logoPath);
      audit(a.d.user, { section: 'settings', action: 'UPDATE', entityType: 'Center', entityId: a.d.centerId, summary: 'Hujjat logosi yangilandi' });
      return NextResponse.json({ ok: true });
    } catch (e) {
      if (e instanceof UploadError) return fail('Logoni saqlab bo‘lmadi', 400);
      throw e;
    }
  });
}

export async function DELETE() {
  return guarded(async () => {
    const a = await requireDocs();
    if ('res' in a) return a.res;
    if (!a.d.admin) return fail("Huquq yo'q", 403);
    const cur = await getDocSettings(a.d.centerId);
    await prisma.center.update({ where: { id: a.d.centerId }, data: { documentSettings: { logoPath: null, directorName: cur.directorName } } });
    await deleteCenterUpload(a.d.centerId, cur.logoPath);
    return NextResponse.json({ ok: true });
  });
}
