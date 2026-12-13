import { timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { telegramConfig, telegramWebhookSecret } from '@/lib/telegram';
import { handleTelegramUpdate, type TgUpdate } from '@/lib/telegram-bot';

function sameSecret(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Telegram bot webhook: faqat to'g'ri maxfiy kalit bilan kelgan so'rovlar qabul qilinadi */
export async function POST(req: NextRequest) {
  if (!telegramConfig().token) {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
  const header = req.headers.get('x-telegram-bot-api-secret-token') || '';
  if (!sameSecret(header, telegramWebhookSecret())) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  try {
    const update = (await req.json()) as TgUpdate;
    await handleTelegramUpdate(update);
  } catch (error) {
    // Telegram qayta-qayta yubormasligi uchun baribir 200 qaytaramiz
    console.error('Telegram webhook error:', error);
  }
  return NextResponse.json({ ok: true });
}
