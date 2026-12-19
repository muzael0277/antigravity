import { NextRequest, NextResponse } from 'next/server';
import { audit } from '@/lib/audit';
import { transferStudentBranch } from '@/lib/student-service';
import { fail, readBody, requireManage, requireStudent, serverError } from '@/lib/student-http';

/**
 * O'quvchining asosiy filialini o'zgartirish. Body: { branchId, confirm? }.
 * Guruhdagi a'zolik, to'lov va hisoblar O'ZGARMAYDI (ular o'z filialini saqlaydi): moliyaviy tarix qayta
 * yozilmaydi. O'quvchi boshqa filial guruhlarida bo'lsa, `409 { needsConfirm, groups }` qaytadi va amal
 * `confirm: true` bilan takrorlanadi. Huquq: `students edit`.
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
    const toBranchId = typeof body.branchId === 'string' ? body.branchId.trim() : '';
    if (!toBranchId) return fail('Filialni tanlang', 400);

    const result = await transferStudentBranch({
      centerId,
      studentId: student.id,
      toBranchId,
      confirm: body.confirm === true,
    });
    if (!result.ok) {
      return fail(result.error, result.status, 'needsConfirm' in result ? { needsConfirm: true, groups: result.groups } : {});
    }

    audit(user, {
      section: 'students',
      action: 'UPDATE',
      entityType: 'Student',
      entityId: student.id,
      summary: `O'quvchi filialga ko'chirildi: ${student.fullName} — ${result.from ?? '—'} → ${result.to}`,
      before: { branchId: student.branchId },
      after: { branchId: toBranchId },
    });
    return NextResponse.json({ ok: true, from: result.from, to: result.to, groupsElsewhere: result.groupsElsewhere });
  } catch (error) {
    return serverError('Student branch transfer', error);
  }
}
