import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { centerBot } from '@/lib/telegram';
import { handleTelegramUpdate, type TgUpdate } from '@/lib/telegram-bot';
import { sameSecret } from '@/lib/secret-box';

/** O'quv markazining o'z boti webhooki (Sozlamalar sahifasida ulanadi) */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ centerId: string }> }
) {
  const { centerId } = await params;
  const center = await prisma.center.findUnique({
    where: { id: centerId },
    select: { telegramWebhookSecret: true },
  });
  const header = req.headers.get('x-telegram-bot-api-secret-token') || '';
  if (!center?.telegramWebhookSecret || !sameSecret(header, center.telegramWebhookSecret)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const bot = await centerBot(centerId);
  if (!bot) return NextResponse.json({ ok: false }, { status: 503 });
  try {
    await handleTelegramUpdate(bot, (await req.json()) as TgUpdate);
  } catch (error) {
    console.error('Center bot webhook error:', error);
  }
  return NextResponse.json({ ok: true });
}
