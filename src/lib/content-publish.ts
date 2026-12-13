import { prisma } from '@/lib/prisma';
import { centerBot, tgApi } from '@/lib/telegram';
import { loadChannel } from '@/lib/social-agent';
import { isPublishable, type ContentKind } from '@/lib/content-core';

/**
 * Postni haqiqatan joylash. Faqat odam tugma bosganda yoki rejalashtirilgan vaqtda
 * (cron) chaqiriladi. Holat avval atomik ravishda PUBLISHING ga o'tkaziladi,
 * shuning uchun bir post ikki marta joylanmaydi.
 */

const graph = () => (process.env.GRAPH_API_BASE || 'https://graph.facebook.com/v21.0').replace(/\/+$/, '');

export function mediaUrl(origin: string, imageId: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}/api/content/media/${imageId}/${token}`;
}

async function publishTelegram(centerId: string, post: { text: string; imageId: string | null }, origin: string) {
  const center = await prisma.center.findUnique({ where: { id: centerId }, select: { telegramChannelId: true } });
  if (!center?.telegramChannelId) throw new Error("Telegram kanal ID kiritilmagan (AI chat sozlamalari)");
  const bot = await centerBot(centerId);
  if (!bot) throw new Error('Markaz Telegram boti ulanmagan');

  const chat_id = center.telegramChannelId;
  if (post.imageId) {
    const img = await prisma.contentImage.findUnique({ where: { id: post.imageId }, select: { token: true } });
    if (!img) throw new Error('Rasm topilmadi');
    const res = await tgApi<{ message_id: number }>(bot.token, 'sendPhoto', {
      chat_id,
      photo: mediaUrl(origin, post.imageId, img.token),
      caption: post.text.slice(0, 1024),
    });
    if (!res.ok) throw new Error(res.description || 'Telegram sendPhoto xatosi');
    return String(res.result?.message_id ?? '');
  }
  const res = await tgApi<{ message_id: number }>(bot.token, 'sendMessage', {
    chat_id,
    text: post.text.slice(0, 4096),
    disable_web_page_preview: true,
  });
  if (!res.ok) throw new Error(res.description || 'Telegram sendMessage xatosi');
  return String(res.result?.message_id ?? '');
}

async function publishInstagram(
  centerId: string,
  kind: ContentKind,
  post: { text: string; imageId: string | null },
  origin: string
) {
  const cfg = await loadChannel(centerId, 'INSTAGRAM');
  if (!cfg || !cfg.enabled) throw new Error('Instagram ulanmagan (Sozlamalar → Ijtimoiy tarmoqlar)');
  if (!post.imageId) throw new Error('Instagram uchun rasm kerak');
  const img = await prisma.contentImage.findUnique({ where: { id: post.imageId }, select: { token: true } });
  if (!img) throw new Error('Rasm topilmadi');

  const auth = { Authorization: `Bearer ${cfg.accessToken}`, 'Content-Type': 'application/json' };
  const body: Record<string, string> = { image_url: mediaUrl(origin, post.imageId, img.token) };
  if (kind === 'INSTAGRAM_STORY') body.media_type = 'STORIES';
  else body.caption = post.text.slice(0, 2200);

  const create = await fetch(`${graph()}/${cfg.externalId}/media`, { method: 'POST', headers: auth, body: JSON.stringify(body) });
  const created = (await create.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!create.ok || !created.id) throw new Error(created.error?.message || 'Instagram media yaratilmadi');

  const publish = await fetch(`${graph()}/${cfg.externalId}/media_publish`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ creation_id: created.id }),
  });
  const published = (await publish.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!publish.ok || !published.id) throw new Error(published.error?.message || 'Instagram nashr qilinmadi');
  return published.id;
}

/** Postni joylaydi. Natija: ok yoki xato matni (post FAILED bo'ladi). */
export async function publishPost(
  centerId: string,
  postId: string,
  origin: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const current = await prisma.contentPost.findFirst({ where: { id: postId, centerId }, select: { status: true } });
  if (!current || !isPublishable(current.status)) return { ok: false, error: "Post joylash uchun mos holatda emas" };

  const claimed = await prisma.contentPost.updateMany({
    where: { id: postId, centerId, status: { in: ['DRAFT', 'SCHEDULED', 'FAILED'] } },
    data: { status: 'PUBLISHING', error: null },
  });
  if (claimed.count !== 1) return { ok: false, error: 'Post allaqachon joylanmoqda' };

  const post = await prisma.contentPost.findUniqueOrThrow({ where: { id: postId } });
  try {
    const externalId =
      post.kind === 'TELEGRAM'
        ? await publishTelegram(centerId, post, origin)
        : await publishInstagram(centerId, post.kind as ContentKind, post, origin);
    await prisma.contentPost.update({
      where: { id: postId },
      data: { status: 'PUBLISHED', publishedAt: new Date(), externalId, error: null },
    });
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Noma\'lum xato';
    await prisma.contentPost.update({ where: { id: postId }, data: { status: 'FAILED', error: message.slice(0, 500) } });
    return { ok: false, error: message };
  }
}
