import { createHash } from 'crypto';
import { prisma } from '@/lib/prisma';
import { openSecret } from '@/lib/secret-box';

/**
 * Telegram Bot API yordamchilari. Ikki xil bot bor:
 *  - platforma boti (TELEGRAM_BOT_TOKEN / TELEGRAM_BOT_USERNAME) — biznes egalari (ADMIN)
 *    ro'yxatdan o'tishi va kirishi uchun;
 *  - markaz boti — har bir markaz egasi «Sozlamalar» sahifasida o'zi qo'shadi. Shu markaz
 *    xodimlari va o'quvchilari saytga /login?markaz=<slug> orqali shu bot bilan kiradi.
 * Markaz boti bo'lmasa, uning foydalanuvchilari platforma boti bilan ishlaydi.
 */

export interface Bot {
  token: string;
  username: string;
  /** null — platforma boti */
  centerId: string | null;
}

export function platformBot(): Bot | null {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  const username = (process.env.TELEGRAM_BOT_USERNAME || '').trim().replace(/^@/, '');
  return token && username ? { token, username, centerId: null } : null;
}

export async function centerBot(centerId: string): Promise<Bot | null> {
  const center = await prisma.center.findUnique({
    where: { id: centerId },
    select: { telegramBotToken: true, telegramBotUsername: true },
  });
  const token = openSecret(center?.telegramBotToken);
  return token && center?.telegramBotUsername
    ? { token, username: center.telegramBotUsername, centerId }
    : null;
}

/** Markaz boti, bo'lmasa platforma boti */
export async function botForCenter(centerId: string | null | undefined): Promise<Bot | null> {
  return (centerId ? await centerBot(centerId) : null) || platformBot();
}

/** Platforma boti webhooki uchun maxfiy kalit (Telegram faqat A-Z a-z 0-9 _ - qabul qiladi) */
export function platformWebhookSecret(): string {
  const explicit = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (explicit) return explicit.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 256);
  const token = platformBot()?.token || '';
  return createHash('sha256').update(`lxcrm-webhook::${token}`).digest('hex');
}

/** Telegram HTML rejimi uchun matnni xavfsizlantirish */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export async function tgApi<T = unknown>(
  token: string,
  method: string,
  payload: Record<string, unknown> = {}
): Promise<{ ok: boolean; result?: T; description?: string }> {
  if (!token) return { ok: false, description: 'Bot tokeni yo‘q' };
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
    return { ok: false, description: "Telegram bilan aloqa yo'q" };
  }
}

export function sendMessage(
  bot: Bot,
  chatId: string | number,
  text: string,
  extra: Record<string, unknown> = {}
) {
  return tgApi(bot.token, 'sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...extra,
  });
}

/** Bot qabul qiladigan yangilanishlar: oddiy xabarlar va Telegram Business (shaxsiy akkaunt) */
export const BOT_ALLOWED_UPDATES = ['message', 'business_connection', 'business_message'];

export const BOT_COMMANDS = [
  { command: 'menu', description: 'Asosiy menyu' },
  { command: 'profil', description: "Mening ma'lumotlarim" },
  { command: 'yordam', description: 'Yordam' },
  { command: 'chiqish', description: 'Telegramni akkauntdan uzish' },
];

let platformHookEnsured = false;
/** Platforma boti webhookini bir marta (har bir server jarayonida) o'rnatadi */
export async function ensurePlatformWebhook(origin: string) {
  const bot = platformBot();
  if (!bot || platformHookEnsured || !origin.startsWith('https://')) return;
  const res = await tgApi(bot.token, 'setWebhook', {
    url: `${origin}/api/telegram/webhook`,
    secret_token: platformWebhookSecret(),
    allowed_updates: BOT_ALLOWED_UPDATES,
  });
  if (res.ok) {
    platformHookEnsured = true;
    await tgApi(bot.token, 'setMyCommands', { commands: BOT_COMMANDS });
  }
}

/** Berilgan foydalanuvchilarga (Telegram ulangan bo'lsa) o'z markazi boti orqali xabar yuborish. Qaytadi: yetkazilganlar soni */
export async function notifyUsers(userIds: string[], text: string) {
  if (userIds.length === 0) return 0;
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(userIds)] }, telegramId: { not: null }, isActive: true },
    select: { telegramId: true, centerId: true },
  });
  if (users.length === 0) return 0;
  const bots = new Map<string, Bot | null>();
  for (const u of users) {
    const key = u.centerId || '';
    if (!bots.has(key)) bots.set(key, await botForCenter(u.centerId));
  }
  const results = await Promise.all(
    users.map((u) => {
      const bot = bots.get(u.centerId || '');
      return bot ? sendMessage(bot, u.telegramId!, text) : null;
    })
  );
  return results.filter((r) => r?.ok).length;
}

/** O'quvchi va uning ota-onalari ID lari */
export async function studentAndParentIds(studentId: string): Promise<string[]> {
  const links = await prisma.parentStudent.findMany({
    where: { studentId },
    select: { parentId: true },
  });
  return [studentId, ...links.map((l) => l.parentId)];
}

/** Markaz xodimlari va o'quvchilari uchun kirish sahifasi (markaz boti bilan) */
export function centerLoginPath(slug: string): string {
  return `/login?markaz=${encodeURIComponent(slug)}`;
}

/**
 * Platforma boti faqat markaz egalari (ADMIN) uchun. Xodim yoki o'quvchining markazida
 * o'z boti bo'lsa, u o'sha bot orqali kirishi kerak — shu botni qaytaradi.
 */
export async function ownCenterBotFor(user: {
  role: string;
  centerId: string | null;
}): Promise<{ username: string; slug: string } | null> {
  if (user.role === 'ADMIN' || !user.centerId) return null;
  const c = await prisma.center.findUnique({
    where: { id: user.centerId },
    select: { slug: true, telegramBotToken: true, telegramBotUsername: true },
  });
  return c?.telegramBotToken && c.telegramBotUsername
    ? { username: c.telegramBotUsername, slug: c.slug }
    : null;
}
