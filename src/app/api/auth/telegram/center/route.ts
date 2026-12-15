import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

/**
 * Markaz kirish sahifasi (/login?markaz=<slug>) uchun: markaz nomi va boti bormi.
 * Faqat ommaviy ma'lumot (nom, bot username) qaytadi.
 */
export async function GET(req: NextRequest) {
  const slug = (req.nextUrl.searchParams.get('markaz') || '').trim().toLowerCase();
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) {
    return NextResponse.json({ error: 'Markaz topilmadi' }, { status: 404 });
  }
  const center = await prisma.center.findUnique({
    where: { slug },
    select: { name: true, telegramBotToken: true, telegramBotUsername: true },
  });
  if (!center) return NextResponse.json({ error: 'Markaz topilmadi' }, { status: 404 });
  return NextResponse.json({
    name: center.name,
    botUsername: center.telegramBotToken ? center.telegramBotUsername : null,
  });
}
