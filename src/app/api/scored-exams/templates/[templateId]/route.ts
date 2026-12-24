import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireExamAuth } from '@/lib/score-exam-http';

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ templateId: string }> }) {
  const { templateId } = await params;
  const a = await requireExamAuth('create');
  if ('res' in a) return a.res;
  const { actor } = a.auth;
  const { count } = await prisma.examTemplate.deleteMany({
    where: { id: templateId, centerId: actor.centerId, ...(actor.role === 'TEACHER' ? { createdById: actor.id } : {}) },
  });
  if (!count) return NextResponse.json({ error: 'Shablon topilmadi' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
