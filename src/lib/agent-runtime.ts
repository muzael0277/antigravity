import { prisma } from '@/lib/prisma';
import { centerIsOpen } from '@/lib/platform-core';
import { decideAgent, isChatMode, type GateReason } from '@/lib/agent-gate';
import { centerHasFeature } from '@/lib/plan-service';
import type { AgentSource } from '@/lib/channels/registry';
import type { Feature } from '@/lib/plans';

/**
 * AI agent shu chatga javob beradimi (bazadan o'qib): bosh admin pauzasi, kanal,
 * tarif, chat sozlamasi va vaqtinchalik pauza. Kanal yoqilgan bo'lsa chat ro'yxatga
 * yoziladi (AI agent sahifasida ko'rinishi va alohida yoqib/o'chirish uchun).
 */
export async function agentGate(opts: {
  centerId: string;
  source: AgentSource;
  chatId: string;
  title?: string | null;
  channelEnabled: boolean;
  feature: Feature;
  defaultOn: boolean;
}): Promise<{ reply: boolean; reason: GateReason }> {
  const center = await prisma.center.findUnique({
    where: { id: opts.centerId },
    select: { aiAgentPaused: true, blockedAt: true, deleteAfter: true },
  });
  // Platforma egasi bloklagan markazda AI javob bermaydi
  if (!center || !centerIsOpen(center)) return { reply: false, reason: 'CHANNEL_OFF' };
  if (!opts.channelEnabled) return { reply: false, reason: 'CHANNEL_OFF' };

  const title = opts.title?.trim().slice(0, 120) || null;
  const chat = await prisma.agentChat.upsert({
    where: { centerId_source_chatId: { centerId: opts.centerId, source: opts.source, chatId: opts.chatId } },
    create: { centerId: opts.centerId, source: opts.source, chatId: opts.chatId, title, lastMessageAt: new Date() },
    update: { lastMessageAt: new Date(), ...(title ? { title } : {}) },
    select: { mode: true, pausedUntil: true },
  });
  return decideAgent({
    centerPaused: center.aiAgentPaused,
    channelEnabled: true,
    planAllows: await centerHasFeature(opts.centerId, opts.feature),
    chatMode: isChatMode(chat.mode) ? chat.mode : 'DEFAULT',
    pausedUntil: chat.pausedUntil,
    defaultOn: opts.defaultOn,
  });
}

/** Chatni vaqtincha pauzaga qo'yish (masalan, egasi o'zi javob yozganda) */
export async function pauseAgentChat(
  centerId: string,
  source: AgentSource,
  chatId: string,
  until: Date | null,
  title?: string | null
) {
  if (!until) return;
  await prisma.agentChat.upsert({
    where: { centerId_source_chatId: { centerId, source, chatId } },
    create: { centerId, source, chatId, title: title?.slice(0, 120) || null, pausedUntil: until, lastMessageAt: new Date() },
    update: { pausedUntil: until, lastMessageAt: new Date() },
  });
}
