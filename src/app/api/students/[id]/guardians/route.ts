import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  GUARDIAN_RELATION_LABELS,
  MAX_GUARDIANS,
  parseGuardianInput,
  type GuardianRelation,
} from '@/lib/student-profile';
import { auditStudentEvent, fail, readBody, requireManage, requireStudent, serverError } from '@/lib/student-http';

/**
 * Ota-ona yoki vasiy kontaktini qo'shish. Body: { fullName, phone, relation?, phone2?, workplace?, notes?, isPrimary? }.
 * Ko'pi bilan 10 ta kontakt; bittasi "asosiy": birinchi kontakt avtomatik asosiy bo'ladi, `isPrimary: true` yuborilsa
 * avvalgisi asosiy bo'lmay qoladi. Ro'yxat profil javobida (`GET /api/students/[id]`) keladi. Huquq: `students edit`.
 */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const r = await requireStudent(context.params, [['students', 'edit']]);
    if ('res' in r) return r.res;
    const { centerId, user, student } = r.ctx;
    const denied = await requireManage(user, 'edit');
    if (denied) return denied;

    const body = await readBody(req);
    if (!body) return fail("So'rov noto'g'ri", 400);
    const parsed = parseGuardianInput(body, { partial: false });
    if (!parsed.ok) return fail(parsed.error, 400);
    const d = parsed.data;

    const created = await prisma.$transaction(async (tx) => {
      // Bir vaqtda ikki so'rov chegaradan oshirmasin va ikkita asosiy kontakt yaratmasin
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`guardian:${student.id}`}, 0))`;
      const count = await tx.studentGuardian.count({ where: { centerId, studentId: student.id } });
      if (count >= MAX_GUARDIANS) return null;
      const isPrimary = d.isPrimary === true || count === 0;
      if (isPrimary) {
        await tx.studentGuardian.updateMany({
          where: { centerId, studentId: student.id, isPrimary: true },
          data: { isPrimary: false },
        });
      }
      const row = await tx.studentGuardian.create({
        data: {
          centerId,
          studentId: student.id,
          fullName: d.fullName ?? '',
          relation: d.relation ?? 'OTHER',
          phone: d.phone ?? null,
          phone2: d.phone2 ?? null,
          workplace: d.workplace ?? null,
          notes: d.notes ?? null,
          isPrimary,
        },
      });
      return { row, count };
    });
    if (!created) return fail(`Ko'pi bilan ${MAX_GUARDIANS} ta kontakt qo'shish mumkin`, 409);

    const relation = GUARDIAN_RELATION_LABELS[created.row.relation as GuardianRelation] ?? created.row.relation;
    auditStudentEvent(
      user,
      student.id,
      `Ota-ona yoki vasiy qo'shildi: ${created.row.fullName} (${relation}) — ${student.fullName}`,
      { guardianCount: created.count + 1 }
    );
    return NextResponse.json({ guardian: created.row }, { status: 201 });
  } catch (error) {
    return serverError('Student guardian create', error);
  }
}
