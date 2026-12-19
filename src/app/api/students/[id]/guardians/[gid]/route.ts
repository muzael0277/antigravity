import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { parseGuardianInput } from '@/lib/student-profile';
import { auditStudentEvent, fail, readBody, requireManage, requireStudent, serverError } from '@/lib/student-http';

type Params = { params: Promise<{ id: string; gid: string }> };

const maskPhone = (p: string | null) => (p ? `…${p.slice(-4)}` : null);

/** Jurnalga telefon raqamlari to'liq yozilmaydi: faqat oxirgi 4 raqam */
const auditView = (g: {
  fullName: string;
  relation: string;
  phone: string | null;
  phone2: string | null;
  workplace: string | null;
  isPrimary: boolean;
}) => ({
  guardianName: g.fullName,
  guardianRelation: g.relation,
  guardianPhone: maskPhone(g.phone),
  guardianPhone2: maskPhone(g.phone2),
  guardianWorkplace: g.workplace,
  guardianPrimary: g.isPrimary,
});

const lock = (studentId: string) => `guardian:${studentId}`;

/**
 * Kontaktni tahrirlash. Asosiy kontaktni to'g'ridan-to'g'ri olib tashlab bo'lmaydi: boshqa kontaktni
 * asosiy qiling (avvalgisi o'zi bekor bo'ladi). Huquq: `students edit`.
 */
export async function PATCH(req: NextRequest, context: Params) {
  try {
    const r = await requireStudent(context.params, [['students', 'edit']]);
    if ('res' in r) return r.res;
    const { centerId, user, student } = r.ctx;
    const denied = await requireManage(user, 'edit');
    if (denied) return denied;
    const { gid } = await context.params;

    const body = await readBody(req);
    if (!body) return fail("So'rov noto'g'ri", 400);
    const parsed = parseGuardianInput(body, { partial: true });
    if (!parsed.ok) return fail(parsed.error, 400);
    const patch = parsed.data;
    if (Object.keys(patch).length === 0) return fail("O'zgartirish uchun maydon yuborilmadi", 400);

    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock(student.id)}, 0))`;
      const current = await tx.studentGuardian.findFirst({ where: { id: gid, centerId, studentId: student.id } });
      if (!current) return { ok: false, error: 'Kontakt topilmadi', status: 404 } as const;
      if (patch.isPrimary === false && current.isPrimary) {
        return {
          ok: false,
          error: "Asosiy kontaktni olib tashlash uchun boshqa kontaktni asosiy qiling",
          status: 400,
        } as const;
      }
      if (patch.isPrimary === true && !current.isPrimary) {
        await tx.studentGuardian.updateMany({
          where: { centerId, studentId: student.id, isPrimary: true },
          data: { isPrimary: false },
        });
      }
      const row = await tx.studentGuardian.update({ where: { id: gid }, data: patch });
      return { ok: true, current, row } as const;
    });
    if (!result.ok) return fail(result.error, result.status);

    audit(user, {
      section: 'students',
      action: 'UPDATE',
      entityType: 'Student',
      entityId: student.id,
      summary: `Ota-ona yoki vasiy o'zgartirildi: ${result.row.fullName} — ${student.fullName}`,
      before: auditView(result.current),
      after: auditView(result.row),
    });
    return NextResponse.json({ guardian: result.row });
  } catch (error) {
    return serverError('Student guardian update', error);
  }
}

/** Kontaktni o'chirish. Asosiy kontakt o'chsa, eng eskisi asosiy bo'ladi. Huquq: `students edit`. */
export async function DELETE(_req: NextRequest, context: Params) {
  try {
    const r = await requireStudent(context.params, [['students', 'edit']]);
    if ('res' in r) return r.res;
    const { centerId, user, student } = r.ctx;
    const denied = await requireManage(user, 'edit');
    if (denied) return denied;
    const { gid } = await context.params;

    const removed = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock(student.id)}, 0))`;
      const current = await tx.studentGuardian.findFirst({ where: { id: gid, centerId, studentId: student.id } });
      if (!current) return null;
      const count = await tx.studentGuardian.count({ where: { centerId, studentId: student.id } });
      await tx.studentGuardian.delete({ where: { id: gid } });
      if (current.isPrimary) {
        const next = await tx.studentGuardian.findFirst({
          where: { centerId, studentId: student.id },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
        });
        if (next) await tx.studentGuardian.update({ where: { id: next.id }, data: { isPrimary: true } });
      }
      return { current, count };
    });
    if (!removed) return fail('Kontakt topilmadi', 404);

    auditStudentEvent(
      user,
      student.id,
      `Ota-ona yoki vasiy o'chirildi: ${removed.current.fullName} — ${student.fullName}`,
      { guardianCount: removed.count - 1 }
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverError('Student guardian delete', error);
  }
}
