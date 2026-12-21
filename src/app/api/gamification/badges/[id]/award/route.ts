import { NextRequest, NextResponse } from 'next/server';
import { audit } from '@/lib/audit';
import { awardBadge } from '@/lib/gamify-service';
import { canTouchStudent, fail, guarded, requireGamify } from '@/lib/gamify-http';

/** Nishonni qo'lda berish (rahbar yoki o'qituvchi — o'z o'quvchisiga) */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    const { g } = a;
    if (!(g.manage || g.isTeacher)) return fail("Huquq yo'q", 403);
    const body = (await req.json().catch(() => null)) as { studentId?: unknown } | null;
    const studentId = typeof body?.studentId === 'string' ? body.studentId : '';
    if (!studentId || !(await canTouchStudent(g, studentId))) return fail("O'quvchi topilmadi", 404);
    const b = await awardBadge(g.centerId, studentId, id, g.user.id);
    audit(g.user, { section: 'kpi', action: 'UPDATE', entityType: 'StudentBadge', entityId: studentId, summary: `Nishon berildi: ${b.name}` });
    return NextResponse.json({ ok: true });
  });
}
