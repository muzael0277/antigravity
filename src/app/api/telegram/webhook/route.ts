import { NextRequest, NextResponse } from 'next/server';
import { platformBot, platformWebhookSecret } from '@/lib/telegram';
import { handleTelegramUpdate, type TgUpdate } from '@/lib/telegram-bot';
import { sameSecret } from '@/lib/secret-box';

/** Platforma boti webhooki (saytga Telegram orqali kirish) */
export async function POST(req: NextRequest) {
  const bot = platformBot();
  if (!bot) return NextResponse.json({ ok: false }, { status: 503 });
  const header = req.headers.get('x-telegram-bot-api-secret-token') || '';
  if (!sameSecret(header, platformWebhookSecret())) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  try {
    await handleTelegramUpdate(bot, (await req.json()) as TgUpdate);
  } catch (error) {
    // Telegram qayta-qayta yubormasligi uchun baribir 200 qaytaramiz
    console.error('Telegram webhook error:', error);
  }
  return NextResponse.json({ ok: true });
}
