import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireMessagesUser } from '@/lib/messages-auth';
import { audit } from '@/lib/audit';
import { parseTemplateInput } from '@/lib/messages-input';

export async function GET() {
  const { user, error } = await requireMessagesUser();
  if (error) return error;
  const templates = await prisma.messageTemplate.findMany({
    where: { centerId: user.centerId },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, text: true, updatedAt: true },
  });
  return NextResponse.json({ templates });
}

export async function POST(req: NextRequest) {
  const { user, error } = await requireMessagesUser({ action: 'edit' });
  if (error) return error;
  const parsed = parseTemplateInput(await req.json().catch(() => ({})));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const count = await prisma.messageTemplate.count({ where: { centerId: user.centerId } });
  if (count >= 200) {
    return NextResponse.json({ error: "Shablonlar soni 200 tadan oshmasin" }, { status: 400 });
  }
  const clash = await prisma.messageTemplate.findFirst({
    where: { centerId: user.centerId, name: { equals: parsed.name, mode: 'insensitive' } },
    select: { id: true },
  });
  if (clash) return NextResponse.json({ error: 'Bu nomdagi shablon mavjud' }, { status: 409 });

  const template = await prisma.messageTemplate.create({
    data: { centerId: user.centerId, name: parsed.name, text: parsed.text, createdById: user.id },
    select: { id: true, name: true, text: true, updatedAt: true },
  });
  audit(user, {
    section: 'messages',
    action: 'CREATE',
    entityType: 'MessageTemplate',
    entityId: template.id,
    summary: `SMS shablon qo'shildi: ${template.name}`,
    after: { name: template.name, text: template.text },
  });
  return NextResponse.json({ template }, { status: 201 });
}
