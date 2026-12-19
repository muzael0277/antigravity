import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { convertTrialToStudent } from '@/lib/trial-service';

/** Sinov o'quvchisini oddiy o'quvchiga aylantirish (dublikatsiz; vaqtinchalik parol faqat yangi hisobda bir marta qaytadi). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    if (!(await can(user, 'leads', 'edit')) || !(await can(user, 'students', 'create'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const enrollGroupId =
      typeof body?.enrollGroupId === 'string' && body.enrollGroupId.trim() ? body.enrollGroupId.trim() : null;
    if (enrollGroupId && !(await can(user, 'groups', 'edit'))) {
      return NextResponse.json({ error: "Guruhga o'quvchi qo'shish huquqi yo'q" }, { status: 403 });
    }

    const { id } = await params;
    const res = await convertTrialToStudent({
      centerId: user.centerId,
      trialId: id,
      actorId: user.id,
      enrollGroupId,
      linkExisting: body?.linkExisting === true,
    });

    if (!res.ok) {
      const extra = 'extra' in res && res.extra ? res.extra : {};
      return NextResponse.json(
        { error: res.error, ...extra },
        { status: res.status }
      );
    }

    audit(user, {
      section: 'leads',
      action: 'UPDATE',
      entityType: 'TrialLesson',
      entityId: id,
      summary: res.linkedExisting
        ? `Sinov mavjud o'quvchiga bog'landi: ${res.fullName}`
        : `Sinov o'quvchisi aylantirildi: ${res.fullName}`,
      after: {
        studentId: res.studentId,
        studentCode: res.studentCode,
        linkedExisting: res.linkedExisting,
        enrolledGroupId: res.enrolledGroupId,
      },
    });

    return NextResponse.json(
      {
        ok: true,
        linkedExisting: res.linkedExisting,
        studentId: res.studentId,
        studentCode: res.studentCode,
        password: res.password,
        enrolledGroupId: res.enrolledGroupId,
        ...(res.enrollWarning ? { enrollWarning: res.enrollWarning } : {}),
        trial: res.trial,
      },
      { status: res.linkedExisting ? 200 : 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Convert trial error:', error);
    return NextResponse.json({ error: "O'quvchiga aylantirishda xatolik yuz berdi" }, { status: 500 });
  }
}
