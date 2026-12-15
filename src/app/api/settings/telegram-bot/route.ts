import { randomBytes } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { BOT_ALLOWED_UPDATES, BOT_COMMANDS, centerBot, centerLoginPath, tgApi } from '@/lib/telegram';
import { sealSecret } from '@/lib/secret-box';
import { appOrigin } from '@/lib/social-auth';

/** Markaz sozlamalari huquqi (standart: faqat ADMIN) */
async function requireAdmin() {
  const user = await getCurrentUser();
  return user && user.centerId && (await can(user, 'settings', 'edit')) ? user : null;
}

/** Markaz botining holati */
export async function GET(req: NextRequest) {
  const user = await requireAdmin();
  if (!user) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

  const center = await prisma.center.findUnique({
    where: { id: user.centerId! },
    select: { slug: true, telegramBotToken: true, telegramBotUsername: true },
  });
  if (!center?.telegramBotToken) return NextResponse.json({ connected: false });
  // Xodimlar va o'quvchilar shu havola orqali markaz boti bilan saytga kiradi
  const loginUrl = `${appOrigin(req)}${centerLoginPath(center.slug)}`;

  const bot = await centerBot(user.centerId!);
  if (!bot) {
    // Shifr kaliti o'zgargan bo'lishi mumkin — tokenni qayta kiritish kerak
    return NextResponse.json({ connected: false, needsReconnect: true });
  }
  const info = await tgApi<{ url: string; last_error_message?: string }>(bot.token, 'getWebhookInfo');
  const linkedUsers = await prisma.user.count({
    where: { centerId: user.centerId!, telegramId: { not: null } },
  });
  return NextResponse.json({
    connected: true,
    username: bot.username,
    working: info.ok && !!info.result?.url,
    lastError: info.result?.last_error_message || (info.ok ? null : info.description) || null,
    linkedUsers,
    loginUrl,
  });
}

/** Bot tokenini qabul qilib, botni markazga ulash */
export async function POST(req: NextRequest) {
  const user = await requireAdmin();
  if (!user) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  const centerId = user.centerId!;

  const body = await req.json().catch(() => ({}));
  const token = String(body.token || '').trim();
  if (!/^\d{5,15}:[A-Za-z0-9_-]{30,50}$/.test(token)) {
    return NextResponse.json(
      { error: "Token noto'g'ri ko'rinishda. @BotFather bergan tokenni to'liq nusxalang (masalan 123456789:AAH...)." },
      { status: 400 }
    );
  }

  const origin = appOrigin(req);
  const testMode = !!process.env.TELEGRAM_API_BASE;
  if (!origin.startsWith('https://') && !testMode) {
    return NextResponse.json(
      { error: `Telegram faqat https manzilli saytga ulanadi (hozir: ${origin}). Saytning Vercel manzilidan foydalaning.` },
      { status: 400 }
    );
  }

  const me = await tgApi<{ id: number; username?: string; is_bot: boolean }>(token, 'getMe');
  if (!me.ok || !me.result?.username) {
    return NextResponse.json(
      { error: 'Telegram bu tokenni qabul qilmadi. Token to‘g‘riligini tekshiring.' },
      { status: 400 }
    );
  }
  const username = me.result.username;

  // Bitta botni ikki markaz ishlata olmaydi (webhook bir-birini almashtirib yuboradi)
  const taken = await prisma.center.findFirst({
    where: { telegramBotUsername: username, id: { not: centerId } },
    select: { id: true },
  });
  if (taken) {
    return NextResponse.json(
      { error: `@${username} boti boshqa o'quv markaziga ulangan. Yangi bot yarating.` },
      { status: 409 }
    );
  }

  const secret = randomBytes(32).toString('hex');
  const hook = await tgApi(token, 'setWebhook', {
    url: `${origin}/api/telegram/webhook/${centerId}`,
    secret_token: secret,
    allowed_updates: BOT_ALLOWED_UPDATES,
    drop_pending_updates: true,
  });
  if (!hook.ok) {
    return NextResponse.json(
      { error: `Botni ulab bo'lmadi: ${hook.description || "noma'lum xato"}` },
      { status: 502 }
    );
  }
  await tgApi(token, 'setMyCommands', { commands: BOT_COMMANDS });

  await prisma.center.update({
    where: { id: centerId },
    data: {
      telegramBotToken: sealSecret(token),
      telegramBotUsername: username,
      telegramWebhookSecret: secret,
    },
  });
  audit(user, {
    section: 'settings',
    action: 'UPDATE',
    entityType: 'TelegramBot',
    entityId: centerId,
    summary: `Markaz Telegram boti ulandi: @${username}`,
    after: { telegramBotUsername: username, telegramBotToken: 'set' },
  });
  return NextResponse.json({ ok: true, username });
}

/** Botni markazdan uzish */
export async function DELETE() {
  const user = await requireAdmin();
  if (!user) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  const bot = await centerBot(user.centerId!);
  if (bot) await tgApi(bot.token, 'deleteWebhook', {});
  await prisma.center.update({
    where: { id: user.centerId! },
    data: { telegramBotToken: null, telegramBotUsername: null, telegramWebhookSecret: null },
  });
  audit(user, {
    section: 'settings',
    action: 'DELETE',
    entityType: 'TelegramBot',
    entityId: user.centerId,
    summary: 'Markaz Telegram boti uzildi',
  });
  return NextResponse.json({ ok: true });
}
