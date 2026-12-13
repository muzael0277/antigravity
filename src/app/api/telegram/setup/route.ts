import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { telegramConfig, telegramWebhookSecret, tgApi } from '@/lib/telegram';
import { BOT_COMMANDS } from '@/lib/telegram-bot';
import { appOrigin } from '@/lib/social-auth';

async function requireAdmin() {
  const user = await getCurrentUser();
  return user && user.role === 'ADMIN' ? user : null;
}

/** Bot holati (admin uchun) */
export async function GET(req: NextRequest) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }
  const { enabled, username } = telegramConfig();
  if (!enabled) return NextResponse.json({ configured: false });
  const info = await tgApi<{ url: string; pending_update_count: number; last_error_message?: string }>(
    'getWebhookInfo'
  );
  const expected = `${appOrigin(req)}/api/telegram/webhook`;
  return NextResponse.json({
    configured: true,
    username,
    reachable: info.ok,
    webhookUrl: info.result?.url || '',
    webhookOk: info.result?.url === expected,
    expectedUrl: expected,
    lastError: info.result?.last_error_message || info.description || null,
  });
}

/** Webhook va buyruqlar ro'yxatini o'rnatish (admin) */
export async function POST(req: NextRequest) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }
  if (!telegramConfig().enabled) {
    return NextResponse.json(
      { error: 'TELEGRAM_BOT_TOKEN va TELEGRAM_BOT_USERNAME sozlanmagan' },
      { status: 400 }
    );
  }
  const url = `${appOrigin(req)}/api/telegram/webhook`;
  if (!url.startsWith('https://')) {
    return NextResponse.json(
      { error: `Telegram faqat https manzilni qabul qiladi (hozir: ${url}). Saytni Vercel'da oching.` },
      { status: 400 }
    );
  }
  const hook = await tgApi('setWebhook', {
    url,
    secret_token: telegramWebhookSecret(),
    allowed_updates: ['message'],
    drop_pending_updates: true,
  });
  if (!hook.ok) {
    return NextResponse.json(
      { error: `Webhook o'rnatilmadi: ${hook.description || "noma'lum xato"}` },
      { status: 502 }
    );
  }
  await tgApi('setMyCommands', { commands: BOT_COMMANDS });
  return NextResponse.json({ ok: true, url });
}
