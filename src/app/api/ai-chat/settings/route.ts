import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAiChatUser } from '@/lib/content-access';

/** Post yuboriladigan Telegram kanal ID'si: @kanal yoki -100... */
export async function PATCH(req: NextRequest) {
  const user = await requireAiChatUser('edit');
  if (!user) return NextResponse.json({ error: 'Ruxsat yo\'q' }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const raw = typeof body.telegramChannelId === 'string' ? body.telegramChannelId.trim() : '';
  if (raw && !/^(@[A-Za-z][A-Za-z0-9_]{4,}|-100\d{5,})$/.test(raw)) {
    return NextResponse.json({ error: "Kanal ID noto'g'ri: @kanal_nomi yoki -100... ko'rinishida bo'lsin" }, { status: 400 });
  }
  await prisma.center.update({ where: { id: user.centerId! }, data: { telegramChannelId: raw || null } });
  return NextResponse.json({ ok: true });
}
