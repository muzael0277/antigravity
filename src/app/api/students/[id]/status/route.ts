import { NextRequest, NextResponse } from 'next/server';
import { rolesUserCanManage } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { STUDENT_STATUS_LABELS } from '@/lib/student-profile';
import { changeStudentStatus } from '@/lib/student-service';
import { fail, readBody, requireStudent, serverError } from '@/lib/student-http';
import { BillingError } from '@/lib/billing-service';

/**
 * O'quvchining akademik holatini o'zgartirish: sinov, o'qiyapti, bitirgan, arxiv.
 * Body: { status, reason?, leaveGroups? }.
 *  - Arxivlash sababi majburiy; arxivlash va bitirish uchun avval guruhlardan chiqish kerak
 *    (`leaveGroups: true` bo'lsa, o'zi chiqariladi: hisoblar mavjud mexanizm bilan to'g'rilanadi).
 *  - Hisob faolligi (`isActive`, kirish huquqi) O'ZGARMAYDI: u `/api/users` orqali alohida boshqariladi.
 * Huquq: arxiv/bitirish/arxivdan tiklash — `students archive`, qolganlari — `students edit`.
 */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const r = await requireStudent(context.params, [['students', 'edit']]);
    if ('res' in r) return r.res;
    const { centerId, user, access, student } = r.ctx;

    const body = await readBody(req);
    if (!body) return fail("So'rov noto'g'ri", 400);

    const heavy = body.status === 'ARCHIVED' || body.status === 'GRADUATED' || student.studentStatus === 'ARCHIVED';
    if (heavy && !access.can('students', 'archive')) {
      return fail("Arxivlash va tiklash huquqingiz yo'q", 403);
    }
    const roles = await rolesUserCanManage(user, heavy ? 'archive' : 'edit');
    if (!roles.includes('STUDENT')) return fail("O'quvchini o'zgartirish huquqingiz yo'q", 403);

    const result = await changeStudentStatus({
      centerId,
      studentId: student.id,
      to: body.status,
      reason: body.reason,
      leaveGroups: body.leaveGroups === true,
      actorId: user.id,
    });
    if (!result.ok) {
      return fail(result.error, result.status, { code: result.code, groups: result.groups });
    }

    const label = STUDENT_STATUS_LABELS[result.to];
    const action = result.to === 'ARCHIVED' ? 'ARCHIVE' : result.from === 'ARCHIVED' ? 'RESTORE' : 'UPDATE';
    audit(user, {
      section: 'students',
      action,
      entityType: 'Student',
      entityId: student.id,
      summary:
        `O'quvchi holati: ${student.fullName} — ${STUDENT_STATUS_LABELS[result.from]} → ${label}` +
        (result.reason ? ` (sabab: ${result.reason})` : '') +
        (result.leftGroups.length ? `; guruhlardan chiqarildi: ${result.leftGroups.join(', ')}` : ''),
      before: { studentStatus: result.from },
      after: { studentStatus: result.to, statusReason: result.reason },
    });
    return NextResponse.json({ ok: true, from: result.from, to: result.to, leftGroups: result.leftGroups });
  } catch (error) {
    if (error instanceof BillingError) return fail(error.message, error.status);
    return serverError('Student status', error);
  }
}
