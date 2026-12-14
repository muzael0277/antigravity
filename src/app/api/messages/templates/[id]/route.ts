import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireMessagesUser } from '@/lib/messages-auth';
import { parseTemplateInput } from '@/lib/messages-input';

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireMessagesUser();
  if (error) return error;
  const { id } = await context.params;
  const existing = await prisma.messageTemplate.findFirst({
    where: { id, centerId: user.centerId },
    select: { id: true },
  });
  if (!existing) return NextResponse.json({ error: 'Shablon topilmadi' }, { status: 404 });

  const parsed = parseTemplateInput(await req.json().catch(() => ({})));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const clash = await prisma.messageTemplate.findFirst({
    where: { centerId: user.centerId, id: { not: id }, name: { equals: parsed.name, mode: 'insensitive' } },
    select: { id: true },
  });
  if (clash) return NextResponse.json({ error: 'Bu nomdagi shablon mavjud' }, { status: 409 });

  const template = await prisma.messageTemplate.update({
    where: { id },
    data: { name: parsed.name, text: parsed.text },
    select: { id: true, name: true, text: true, updatedAt: true },
  });
  return NextResponse.json({ template });
}

export async function DELETE(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireMessagesUser();
  if (error) return error;
  const { id } = await context.params;
  const res = await prisma.messageTemplate.deleteMany({ where: { id, centerId: user.centerId } });
  if (res.count === 0) return NextResponse.json({ error: 'Shablon topilmadi' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
