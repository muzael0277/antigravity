import { NextRequest, NextResponse } from 'next/server';
import { featureBlock } from '@/lib/plan-service';
import { prisma } from '@/lib/prisma';
import { requireAiChatUser } from '@/lib/content-access';
import { createDraft } from '@/lib/content-ai';
import { isContentKind } from '@/lib/content-core';

/** Oxirgi postlar (kalendar va qoralamalar uchun) + markaz sozlamalari */
export async function GET() {
  const user = await requireAiChatUser();
  if (!user) return NextResponse.json({ error: 'Ruxsat yo\'q' }, { status: 403 });
  const [posts, center, social] = await Promise.all([
    prisma.contentPost.findMany({
      where: { centerId: user.centerId! },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true,
        kind: true,
        brief: true,
        text: true,
        imageId: true,
        status: true,
        scheduledAt: true,
        publishedAt: true,
        error: true,
        createdAt: true,
      },
    }),
    prisma.center.findUnique({ where: { id: user.centerId! }, select: { telegramChannelId: true, telegramBotUsername: true } }),
    prisma.socialChannel.findUnique({
      where: { centerId_channel: { centerId: user.centerId!, channel: 'INSTAGRAM' } },
      select: { enabled: true },
    }),
  ]);
  return NextResponse.json({
    posts,
    settings: {
      telegramChannelId: center?.telegramChannelId ?? null,
      telegramBotReady: !!center?.telegramBotUsername,
      instagramConnected: !!social?.enabled,
    },
  });
}

/** AI qoralama yaratadi. Hech narsa joylanmaydi. */
export async function POST(req: NextRequest) {
  const user = await requireAiChatUser('create');
  if (!user) return NextResponse.json({ error: 'Ruxsat yo\'q' }, { status: 403 });
  {
    const blocked = await featureBlock(user.centerId!, 'aiContent');
    if (blocked) return NextResponse.json({ error: blocked, planLimit: true }, { status: 402 });
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!isContentKind(body.kind)) return NextResponse.json({ error: "Kanal turini tanlang" }, { status: 400 });
  const brief = String(body.brief ?? '').trim();
  if (brief.length < 3) return NextResponse.json({ error: "Post mavzusini yozing" }, { status: 400 });

  const result = await createDraft({
    centerId: user.centerId!,
    userId: user.id,
    kind: body.kind,
    brief,
    withImage: body.withImage === true,
  });
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: 502 });
  return NextResponse.json({ post: result.post, imageNote: result.imageNote }, { status: 201 });
}
