import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAiChatUser } from '@/lib/content-access';

type Ctx = { params: Promise<{ id: string }> };

/** Ko'rib chiqish uchun rasm (faqat o'z markazi, kirgan admin/marketing) */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const user = await requireAiChatUser();
  if (!user) return NextResponse.json({ error: 'Ruxsat yo\'q' }, { status: 403 });
  const { id } = await params;
  const img = await prisma.contentImage.findFirst({ where: { id, centerId: user.centerId! }, select: { mimeType: true, data: true } });
  if (!img) return NextResponse.json({ error: 'Topilmadi' }, { status: 404 });
  return new NextResponse(new Uint8Array(img.data), {
    headers: { 'Content-Type': img.mimeType, 'Cache-Control': 'private, max-age=3600' },
  });
}
