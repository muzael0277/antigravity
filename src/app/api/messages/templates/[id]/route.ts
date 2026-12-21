import { archiveThenDelete } from '@/lib/archive-service';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireMessagesUser } from '@/lib/messages-auth';
import { audit } from '@/lib/audit';
import { parseTemplateInput } from '@/lib/messages-input';

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireMessagesUser({ action: 'edit' });
  if (error) return error;
  const { id } = await context.params;
  const existing = await prisma.messageTemplate.findFirst({
    where: { id, centerId: user.centerId },
    select: { id: true, name: true, text: true },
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
  audit(user, {
    section: 'messages',
    action: 'UPDATE',
    entityType: 'MessageTemplate',
    entityId: id,
    summary: `SMS shablon o'zgartirildi: ${template.name}`,
    before: { name: existing.name, text: existing.text },
    after: { name: template.name, text: template.text },
  });
  return NextResponse.json({ template });
}

export async function DELETE(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireMessagesUser({ action: 'archive' });
  if (error) return error;
  const { id } = await context.params;
  const old = await prisma.messageTemplate.findFirst({
    where: { id, centerId: user.centerId },
    select: { id: true, name: true, text: true, createdById: true, createdAt: true },
  });
  if (!old) return NextResponse.json({ error: 'Shablon topilmadi' }, { status: 404 });
  await archiveThenDelete(user, user.centerId, 'MESSAGE_TEMPLATE', old, (tx) => tx.messageTemplate.deleteMany({ where: { id, centerId: user.centerId } }));
  audit(user, {
    section: 'messages',
    action: 'DELETE',
    entityType: 'MessageTemplate',
    entityId: id,
    summary: `SMS shablon o'chirildi: ${old.name}`,
    before: { name: old.name, text: old.text },
  });
  return NextResponse.json({ ok: true });
}
