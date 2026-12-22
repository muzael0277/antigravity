import { after, NextResponse } from 'next/server';
import { onStudentRegistered } from '@/lib/messages';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { convertToStudent } from '@/lib/lead-service';

/** Lidni o'quvchiga aylantirish. Parol faqat shu javobda qaytadi. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    if (!(await can(user, 'leads', 'edit')) || !(await can(user, 'students', 'create'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const { id } = await params;
    const r = await convertToStudent(user.centerId, id, user.id);
    if (!r.ok) return NextResponse.json({ error: r.error, ...(r.planLimit ? { planLimit: true } : {}) }, { status: r.status });
    const cid = user.centerId;
    after(() => onStudentRegistered(cid, r.studentId));
    audit(user, {
      section: 'leads',
      action: 'UPDATE',
      entityType: 'Lead',
      entityId: id,
      summary: `Lid o'quvchiga aylantirildi: ${r.fullName}`,
      after: { studentId: r.studentId, studentCode: r.studentCode },
    });
    return NextResponse.json(
      { ok: true, studentId: r.studentId, studentCode: r.studentCode, password: r.password },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Convert lead error:', error);
    return NextResponse.json({ error: "O'quvchiga aylantirishda xatolik" }, { status: 500 });
  }
}
