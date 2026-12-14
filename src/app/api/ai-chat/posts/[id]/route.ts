import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAiChatUser } from '@/lib/content-access';
import { clampPostText, isContentKind, isEditable, parseScheduleInput, type ContentKind } from '@/lib/content-core';

type Ctx = { params: Promise<{ id: string }> };

async function findOwn(id: string, centerId: string) {
  return prisma.contentPost.findFirst({ where: { id, centerId } });
}

/** Matn, kanal, rejalashtirish. Nashr qilingan post o'zgarmaydi. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const user = await requireAiChatUser('edit');
  if (!user) return NextResponse.json({ error: 'Ruxsat yo\'q' }, { status: 403 });
  const { id } = await params;
  const post = await findOwn(id, user.centerId!);
  if (!post) return NextResponse.json({ error: 'Post topilmadi' }, { status: 404 });
  if (!isEditable(post.status)) return NextResponse.json({ error: 'Bu postni o\'zgartirib bo\'lmaydi' }, { status: 409 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const kind: ContentKind = isContentKind(body.kind) ? body.kind : (post.kind as ContentKind);
  const data: Record<string, unknown> = {};
  if (kind !== post.kind) data.kind = kind;
  if (typeof body.text === 'string') {
    data.text = clampPostText(kind, body.text);
  } else if (kind !== post.kind) {
    data.text = clampPostText(kind, post.text);
  }

  if (body.unschedule === true) {
    data.status = 'DRAFT';
    data.scheduledAt = null;
  } else if (body.scheduledAt !== undefined) {
    const when = parseScheduleInput(body.scheduledAt);
    if (!when) return NextResponse.json({ error: "Vaqt noto'g'ri yoki o'tib ketgan" }, { status: 400 });
    data.status = 'SCHEDULED';
    data.scheduledAt = when;
  }
  if (Object.keys(data).length === 0) return NextResponse.json({ error: 'Nimani o\'zgartirish kerak?' }, { status: 400 });
  if (data.status === undefined && post.status === 'FAILED') data.status = 'DRAFT';

  const updated = await prisma.contentPost.update({ where: { id }, data, select: { id: true, status: true, scheduledAt: true, text: true, kind: true } });
  return NextResponse.json({ post: updated });
}

/** Qoralamani o'chirish. Joylanayotgan postni o'chirib bo'lmaydi. */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const user = await requireAiChatUser('archive');
  if (!user) return NextResponse.json({ error: 'Ruxsat yo\'q' }, { status: 403 });
  const { id } = await params;
  const post = await findOwn(id, user.centerId!);
  if (!post) return NextResponse.json({ error: 'Post topilmadi' }, { status: 404 });
  if (post.status === 'PUBLISHING') return NextResponse.json({ error: 'Post hozir joylanmoqda' }, { status: 409 });
  await prisma.contentPost.delete({ where: { id } });
  if (post.imageId) await prisma.contentImage.deleteMany({ where: { id: post.imageId, centerId: user.centerId! } });
  return NextResponse.json({ ok: true });
}
