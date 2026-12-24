import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { parseCriteria } from '@/lib/score-exam-core';
import { requireExamAuth } from '@/lib/score-exam-http';

/** Markazning saqlangan mezon shablonlari */
export async function GET() {
  const a = await requireExamAuth('view');
  if ('res' in a) return a.res;
  const templates = await prisma.examTemplate.findMany({
    where: { centerId: a.auth.actor.centerId },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, criteria: true, createdById: true },
  });
  const { actor } = a.auth;
  return NextResponse.json({
    templates: templates.map(({ createdById, ...t }) => ({ ...t, canDelete: actor.role !== 'TEACHER' || createdById === actor.id })),
  });
}

/** Shablon saqlash. Shu nomli shablon bo'lsa yangilanadi; o'qituvchi faqat o'zinikini yangilaydi. */
export async function POST(req: NextRequest) {
  const a = await requireExamAuth('create');
  if ('res' in a) return a.res;
  const { actor } = a.auth;
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name || name.length > 40) return NextResponse.json({ error: "Shablon nomi 1–40 belgi bo'lsin" }, { status: 400 });
  const parsed = parseCriteria(b.criteria);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const key = { centerId_name: { centerId: actor.centerId, name } };
  const existing = await prisma.examTemplate.findUnique({ where: key, select: { createdById: true } });
  if (existing && actor.role === 'TEACHER' && existing.createdById !== actor.id) {
    return NextResponse.json({ error: 'Bu nomli shablon bor, boshqa nom tanlang' }, { status: 409 });
  }
  const criteria = parsed.data as unknown as Prisma.InputJsonValue;
  const saved = await prisma.examTemplate.upsert({
    where: key,
    create: { centerId: actor.centerId, name, criteria, createdById: actor.id },
    update: { criteria },
    select: { id: true },
  });
  return NextResponse.json({ id: saved.id }, { status: 201 });
}
