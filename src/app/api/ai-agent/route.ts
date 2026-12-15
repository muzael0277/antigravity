import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireCenterAdmin } from '@/lib/ai-agent-auth';
import { audit } from '@/lib/audit';
import { getCenterPlan } from '@/lib/plan-service';
import { featureErrorMessage, hasFeature } from '@/lib/plans';
import { AGENT_SOURCES } from '@/lib/channels/registry';
import { isGroupMode } from '@/lib/agent-gate';
import { BOT_ALLOWED_UPDATES, centerBot, tgApi } from '@/lib/telegram';
import { appOrigin } from '@/lib/social-auth';

const settingsSelect = {
  aiAgentPaused: true,
  aiReplyTelegram: true,
  aiGroupMode: true,
  aiReplyBusiness: true,
  aiBusinessScope: true,
  aiOwnerPauseMin: true,
  aiInstructions: true,
  telegramBotUsername: true,
} as const;

/** AI agent: umumiy sozlamalar, kanallar, Business ulanish va chatlar ro'yxati */
export async function GET() {
  const { user, error } = await requireCenterAdmin();
  if (error) return error;
  const centerId = user.centerId;
  const [center, plan, chats, business, socials] = await Promise.all([
    prisma.center.findUnique({ where: { id: centerId }, select: settingsSelect }),
    getCenterPlan(centerId),
    prisma.agentChat.findMany({
      where: { centerId },
      orderBy: { lastMessageAt: 'desc' },
      take: 200,
      select: { id: true, source: true, chatId: true, title: true, mode: true, pausedUntil: true, lastMessageAt: true },
    }),
    prisma.telegramBusinessConnection.findMany({
      where: { centerId },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, canReply: true, isEnabled: true, updatedAt: true },
    }),
    prisma.socialChannel.findMany({ where: { centerId }, select: { channel: true, enabled: true } }),
  ]);
  if (!center) return NextResponse.json({ error: 'Markaz topilmadi' }, { status: 404 });
  const { telegramBotUsername, ...settings } = center;
  return NextResponse.json({
    settings,
    botUsername: telegramBotUsername,
    plan: {
      name: plan.def.name,
      aiAgent: hasFeature(plan.key, 'aiAgent'),
      aiAllChats: hasFeature(plan.key, 'aiAllChats'),
    },
    sources: AGENT_SOURCES,
    socials,
    business,
    chats,
  });
}

/** Umumiy sozlamalarni o'zgartirish (faqat yuborilgan maydonlar) */
export async function PATCH(req: NextRequest) {
  const { user, error } = await requireCenterAdmin();
  if (error) return error;
  const centerId = user.centerId;
  const body = await req.json().catch(() => ({}));
  const data: Record<string, unknown> = {};

  if (typeof body.aiAgentPaused === 'boolean') data.aiAgentPaused = body.aiAgentPaused;
  if (typeof body.aiReplyTelegram === 'boolean') data.aiReplyTelegram = body.aiReplyTelegram;
  if (body.aiGroupMode !== undefined) {
    if (!isGroupMode(body.aiGroupMode)) return NextResponse.json({ error: "Guruh rejimi noto'g'ri" }, { status: 400 });
    data.aiGroupMode = body.aiGroupMode;
  }
  if (typeof body.aiReplyBusiness === 'boolean') data.aiReplyBusiness = body.aiReplyBusiness;
  if (body.aiBusinessScope !== undefined) {
    if (body.aiBusinessScope !== 'SELECTED' && body.aiBusinessScope !== 'ALL') {
      return NextResponse.json({ error: "Qamrov noto'g'ri" }, { status: 400 });
    }
    data.aiBusinessScope = body.aiBusinessScope;
  }
  if (body.aiOwnerPauseMin !== undefined) {
    const m = Number(body.aiOwnerPauseMin);
    if (!Number.isInteger(m) || m < 0 || m > 1440) {
      return NextResponse.json({ error: 'Pauza 0 dan 1440 daqiqagacha' }, { status: 400 });
    }
    data.aiOwnerPauseMin = m;
  }
  if (body.aiInstructions !== undefined) {
    if (body.aiInstructions !== null && typeof body.aiInstructions !== 'string') {
      return NextResponse.json({ error: "Ko'rsatma noto'g'ri" }, { status: 400 });
    }
    data.aiInstructions = body.aiInstructions?.trim().slice(0, 2000) || null;
  }
  if (Object.keys(data).length === 0) return NextResponse.json({ error: "O'zgarish yo'q" }, { status: 400 });

  // Yoqilayotgan imkoniyat tarifda bo'lishi kerak
  const plan = await getCenterPlan(centerId);
  if (data.aiReplyTelegram === true && !hasFeature(plan.key, 'aiAgent')) {
    return NextResponse.json({ error: featureErrorMessage(plan.def.name, 'aiAgent'), planLimit: true }, { status: 402 });
  }
  if (
    ((data.aiGroupMode && data.aiGroupMode !== 'OFF') || data.aiReplyBusiness === true) &&
    !hasFeature(plan.key, 'aiAllChats')
  ) {
    return NextResponse.json({ error: featureErrorMessage(plan.def.name, 'aiAllChats'), planLimit: true }, { status: 402 });
  }

  const before = await prisma.center.findUnique({ where: { id: centerId }, select: settingsSelect });
  const after = await prisma.center.update({ where: { id: centerId }, data, select: settingsSelect });
  audit(user, {
    section: 'settings',
    action: 'UPDATE',
    entityType: 'Center',
    entityId: centerId,
    summary: 'AI agent sozlamalari',
    before,
    after,
  });
  const { telegramBotUsername: _u, ...settings } = after;
  void _u;
  return NextResponse.json({ settings });
}

/**
 * Markaz boti webhookini yangilash: Telegram Business xabarlari ham kelishi uchun.
 * (Avval ulangan botlar faqat oddiy xabarlarni olardi.)
 */
export async function POST(req: NextRequest) {
  const { user, error } = await requireCenterAdmin();
  if (error) return error;
  const body = await req.json().catch(() => ({}));
  if (body?.action !== 'refresh_webhook') return NextResponse.json({ error: "Amal noto'g'ri" }, { status: 400 });
  const [bot, center] = await Promise.all([
    centerBot(user.centerId),
    prisma.center.findUnique({ where: { id: user.centerId }, select: { telegramWebhookSecret: true } }),
  ]);
  if (!bot || !center?.telegramWebhookSecret) {
    return NextResponse.json({ error: 'Avval Sozlamalarda markaz botini ulang' }, { status: 400 });
  }
  const origin = appOrigin(req);
  if (!origin.startsWith('https://')) {
    return NextResponse.json({ error: 'Webhook faqat https saytda ishlaydi' }, { status: 400 });
  }
  const hook = await tgApi(bot.token, 'setWebhook', {
    url: `${origin}/api/telegram/webhook/${user.centerId}`,
    secret_token: center.telegramWebhookSecret,
    allowed_updates: BOT_ALLOWED_UPDATES,
  });
  if (!hook.ok) {
    return NextResponse.json({ error: `Telegram rad etdi: ${hook.description || "noma'lum xato"}` }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
