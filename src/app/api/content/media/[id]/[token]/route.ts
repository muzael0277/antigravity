import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

type Ctx = { params: Promise<{ id: string; token: string }> };

/**
 * Ochiq rasm: Telegram va Instagram (Meta) shu URL'dan yuklab oladi.
 * Faqat tasodifiy token to'g'ri bo'lsa beriladi.
 */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const { id, token } = await params;
  const img = await prisma.contentImage.findFirst({ where: { id, token }, select: { mimeType: true, data: true } });
  if (!img) return NextResponse.json({ error: 'Topilmadi' }, { status: 404 });
  return new NextResponse(new Uint8Array(img.data), {
    headers: { 'Content-Type': img.mimeType, 'Cache-Control': 'public, max-age=86400' },
  });
}
