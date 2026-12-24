import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { isYmd } from '@/lib/group-schedule';
import { parseCriteria, parseNumber } from '@/lib/score-exam-core';
import { buildSheet, isCenterTeacher } from '@/lib/score-exam-service';
import { requireExam } from '@/lib/score-exam-http';

type Ctx = { params: Promise<{ id: string }> };

/** Imtihon + mezonlar + o'quvchilar natijasi (reyting bilan) + statistika */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  const r = await requireExam(id, 'view');
  if ('res' in r) return r.res;
  const { exam } = r;
  const sheet = await buildSheet(exam);
  return NextResponse.json({
    exam: {
      id: exam.id,
      title: exam.title,
      examDate: exam.examDate,
      passingPercent: exam.passingPercent,
      notes: exam.notes,
      group: exam.group ? { id: exam.group.id, name: exam.group.name } : null,
      examiner: exam.examiner,
      criteria: exam.criteria.map((c) => ({ id: c.id, name: c.name, maxPoints: c.maxPoints, weight: c.weight })),
    },
    rows: sheet.rows,
    stats: sheet.stats,
  });
}

/** Nom, sana, o'tish bali, izoh. Mezonlar faqat hali natija kiritilmagan imtihonda o'zgaradi. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  const r = await requireExam(id, 'edit');
  if ('res' in r) return r.res;
  const { exam, auth } = r;
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const data: Record<string, unknown> = {};
  if (b.title !== undefined) {
    const t = typeof b.title === 'string' ? b.title.trim() : '';
    if (!t || t.length > 120) return NextResponse.json({ error: "Imtihon nomi 1–120 belgi bo'lsin" }, { status: 400 });
    data.title = t;
  }
  if (b.examDate !== undefined) {
    if (!isYmd(b.examDate)) return NextResponse.json({ error: "Imtihon sanasi noto'g'ri" }, { status: 400 });
    data.examDate = b.examDate;
  }
  if (b.passingPercent !== undefined) {
    const p = parseNumber(b.passingPercent);
    if (!p.ok || p.data === null || p.data < 0 || p.data > 100) return NextResponse.json({ error: "O'tish bali 0–100% bo'lsin" }, { status: 400 });
    data.passingPercent = p.data;
  }
  if (b.notes !== undefined) data.notes = typeof b.notes === 'string' && b.notes.trim() ? b.notes.trim().slice(0, 1000) : null;
  if (b.groupId !== undefined) {
    const groupId = typeof b.groupId === 'string' && b.groupId ? b.groupId : null;
    if (groupId !== exam.groupId) {
      const teacher = auth.actor.role === 'TEACHER';
      if (!groupId && teacher) return NextResponse.json({ error: "O'qituvchi imtihoni o'z guruhiga tegishli bo'lishi kerak" }, { status: 400 });
      if (groupId) {
        const group = await prisma.group.findFirst({
          where: { id: groupId, centerId: auth.actor.centerId, ...(teacher ? { teacherId: auth.actor.id } : {}) },
          select: { id: true },
        });
        if (!group) return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 404 });
      }
      data.groupId = groupId;
    }
  }
  // Nazoratchini faqat o'qituvchi bo'lmagan xodim almashtiradi
  if (b.examinerId !== undefined && auth.actor.role !== 'TEACHER' && b.examinerId !== exam.examinerId) {
    const examinerId = typeof b.examinerId === 'string' ? b.examinerId : '';
    if (!examinerId) return NextResponse.json({ error: "Imtihon oluvchi o'qituvchini tanlang" }, { status: 400 });
    if (!(await isCenterTeacher(auth.actor.centerId, examinerId))) return NextResponse.json({ error: "O'qituvchi topilmadi" }, { status: 404 });
    data.examinerId = examinerId;
  }
  let newCriteria: ReturnType<typeof parseCriteria> | null = null;
  if (b.criteria !== undefined) {
    const used = await prisma.scoredExamResult.count({ where: { examId: exam.id } });
    if (used > 0) return NextResponse.json({ error: "Natijalar kiritilgan: mezonlarni o'zgartirib bo'lmaydi" }, { status: 409 });
    newCriteria = parseCriteria(b.criteria);
    if (!newCriteria.ok) return NextResponse.json({ error: newCriteria.error }, { status: 400 });
  }
  if (Object.keys(data).length === 0 && !newCriteria) return NextResponse.json({ error: "O'zgartirish yo'q" }, { status: 400 });
  await prisma.$transaction(async (tx) => {
    if (Object.keys(data).length) await tx.scoredExam.update({ where: { id: exam.id }, data });
    if (newCriteria?.ok) {
      await tx.scoredExamCriterion.deleteMany({ where: { examId: exam.id } });
      await tx.scoredExamCriterion.createMany({
        data: newCriteria.data.map((c, i) => ({ examId: exam.id, name: c.name, maxPoints: c.maxPoints, weight: c.weight, position: i })),
      });
    }
  });
  audit(auth.user, { section: 'tests', action: 'UPDATE', entityType: 'ScoredExam', entityId: exam.id, summary: `Imtihon o'zgartirildi: ${exam.title}` });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  const r = await requireExam(id, 'archive');
  if ('res' in r) return r.res;
  await prisma.scoredExam.delete({ where: { id: r.exam.id } });
  audit(r.auth.user, { section: 'tests', action: 'DELETE', entityType: 'ScoredExam', entityId: r.exam.id, summary: `Imtihon o'chirildi: ${r.exam.title}` });
  return NextResponse.json({ ok: true });
}
