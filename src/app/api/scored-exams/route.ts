import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { parseExamInput } from '@/lib/score-exam-core';
import { examWhere, isCenterTeacher } from '@/lib/score-exam-service';
import { requireExamAuth } from '@/lib/score-exam-http';

/** Ro'yxat: `?groupId=` bilan guruh bo'yicha. O'qituvchi faqat o'z guruhlari imtihonlarini ko'radi. */
export async function GET(req: NextRequest) {
  const a = await requireExamAuth('view');
  if ('res' in a) return a.res;
  const { actor } = a.auth;
  const groupId = new URL(req.url).searchParams.get('groupId');
  const exams = await prisma.scoredExam.findMany({
    where: { ...examWhere(actor), ...(groupId ? { groupId } : {}) },
    orderBy: [{ examDate: 'desc' }, { createdAt: 'desc' }],
    take: 500,
    include: {
      group: { select: { id: true, name: true } },
      criteria: { select: { id: true } },
      examiner: { select: { fullName: true } },
      _count: { select: { results: true } },
    },
  });
  return NextResponse.json({
    exams: exams.map((e) => ({
      id: e.id,
      title: e.title,
      examDate: e.examDate,
      passingPercent: e.passingPercent,
      group: e.group,
      examiner: e.examiner?.fullName ?? null,
      criteriaCount: e.criteria.length,
      resultsCount: e._count.results,
    })),
  });
}

export async function POST(req: NextRequest) {
  const a = await requireExamAuth('create');
  if ('res' in a) return a.res;
  const { user, actor } = a.auth;
  const body = await req.json().catch(() => null);
  const parsed = parseExamInput(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const d = parsed.data;
  if (d.groupId) {
    const group = await prisma.group.findFirst({
      where: { id: d.groupId, centerId: actor.centerId, ...(actor.role === 'TEACHER' ? { teacherId: actor.id } : {}) },
      select: { id: true },
    });
    if (!group) return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 404 });
  } else if (actor.role === 'TEACHER') {
    return NextResponse.json({ error: "O'qituvchi imtihonni faqat o'z guruhi uchun yarata oladi" }, { status: 400 });
  }
  // O'qituvchi yaratsa nazoratchi o'zi; boshqalar o'qituvchini tanlashi shart
  const examinerId = actor.role === 'TEACHER' ? actor.id : typeof body?.examinerId === 'string' ? body.examinerId : '';
  if (!examinerId) return NextResponse.json({ error: "Imtihon oluvchi o'qituvchini tanlang" }, { status: 400 });
  if (actor.role !== 'TEACHER' && !(await isCenterTeacher(actor.centerId, examinerId))) {
    return NextResponse.json({ error: "O'qituvchi topilmadi" }, { status: 404 });
  }
  const exam = await prisma.scoredExam.create({
    data: {
      centerId: actor.centerId,
      groupId: d.groupId,
      title: d.title,
      examDate: d.examDate,
      passingPercent: d.passingPercent,
      notes: d.notes,
      createdById: actor.id,
      examinerId,
      criteria: { create: d.criteria.map((c, i) => ({ name: c.name, maxPoints: c.maxPoints, weight: c.weight, position: i })) },
    },
    select: { id: true },
  });
  audit(user, { section: 'tests', action: 'CREATE', entityType: 'ScoredExam', entityId: exam.id, summary: `Imtihon yaratildi: ${d.title}` });
  return NextResponse.json({ id: exam.id }, { status: 201 });
}
