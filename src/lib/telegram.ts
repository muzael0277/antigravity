import { createHash } from 'crypto';
import { prisma } from '@/lib/prisma';

/**
 * Telegram Bot API bilan ishlash uchun yordamchilar.
 * Sozlamalar: TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME (va ixtiyoriy TELEGRAM_WEBHOOK_SECRET).
 */

export function telegramConfig() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  const username = (process.env.TELEGRAM_BOT_USERNAME || '').trim().replace(/^@/, '');
  return { token, username, enabled: !!token && !!username };
}

/** Webhook so'rovlarini tekshirish uchun maxfiy kalit (Telegram faqat A-Z a-z 0-9 _ - qabul qiladi) */
export function telegramWebhookSecret(): string {
  const explicit = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (explicit) return explicit.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 256);
  const { token } = telegramConfig();
  return createHash('sha256').update(`lxcrm-webhook::${token}`).digest('hex');
}

/** Telegram HTML rejimi uchun matnni xavfsizlantirish */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export async function tgApi<T = unknown>(
  method: string,
  payload: Record<string, unknown> = {}
): Promise<{ ok: boolean; result?: T; description?: string }> {
  const { token } = telegramConfig();
  if (!token) return { ok: false, description: 'TELEGRAM_BOT_TOKEN sozlanmagan' };
  try {
    // TELEGRAM_API_BASE — faqat test uchun (mahalliy soxta server); odatda kerak emas
    const base = process.env.TELEGRAM_API_BASE?.trim() || 'https://api.telegram.org';
    const res = await fetch(`${base}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    });
    return (await res.json()) as { ok: boolean; result?: T; description?: string };
  } catch (error) {
    console.error(`Telegram ${method} error:`, error);
    return { ok: false, description: 'Telegram bilan aloqa yo\'q' };
  }
}

export function sendMessage(
  chatId: string | number,
  text: string,
  extra: Record<string, unknown> = {}
) {
  return tgApi('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...extra,
  });
}

/** Berilgan foydalanuvchilarga (Telegram ulangan bo'lsa) xabar yuborish. Xatolar e'tiborsiz qoldiriladi. */
export async function notifyUsers(userIds: string[], text: string) {
  if (!telegramConfig().token || userIds.length === 0) return;
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(userIds)] }, telegramId: { not: null }, isActive: true },
    select: { telegramId: true },
  });
  await Promise.all(users.map((u) => sendMessage(u.telegramId!, text)));
}

/** O'quvchi va uning ota-onalari ID lari */
export async function studentAndParentIds(studentId: string): Promise<string[]> {
  const links = await prisma.parentStudent.findMany({
    where: { studentId },
    select: { parentId: true },
  });
  return [studentId, ...links.map((l) => l.parentId)];
}
