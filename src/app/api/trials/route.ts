import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { parseCreateTrialInput } from '@/lib/trial-core';
import { createTrial, listTrials } from '@/lib/trial-service';

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'leads', 'view'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

  const sp = new URL(req.url).searchParams;
  const res = await listTrials({
    centerId: user.centerId,
    actor: { id: user.id, role: user.role },
    tab: sp.get('tab'),
    q: sp.get('q'),
    groupId: sp.get('groupId'),
    teacherId: sp.get('teacherId'),
    responsibleId: sp.get('responsibleId'),
    branchId: sp.get('branchId'),
    from: sp.get('from'),
    to: sp.get('to'),
    leadId: sp.get('leadId'),
  });
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });

  const [edit, createLead, createStudent, enrollGroup] = await Promise.all([
    can(user, 'leads', 'edit'),
    can(user, 'leads', 'create'),
    can(user, 'students', 'create'),
    can(user, 'groups', 'edit'),
  ]);

  return NextResponse.json({
    ...res,
    permissions: {
      view: true,
      edit,
      createLead,
      convert: edit && createStudent,
      enrollGroup,
      isAdmin: user.role === 'ADMIN',
    },
  });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    if (!(await can(user, 'leads', 'edit'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: "Noto'g'ri so'rov tanasi" }, { status: 400 });
    }

    const parsed = parseCreateTrialInput(body, new Date(), { isAdmin: user.role === 'ADMIN' });
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const res = await createTrial({
      centerId: user.centerId,
      actorId: user.id,
      actorBranchId: user.branchId,
      input: parsed.data,
    });
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });

    audit(user, {
      section: 'leads',
      action: 'CREATE',
      entityType: 'TrialLesson',
      entityId: res.trial.id,
      summary: `Sinov darsiga yozildi: ${res.trial.lead.fullName} (${res.trial.scheduledDateYmd})`,
      after: {
        leadId: res.trial.leadId,
        groupId: res.trial.groupId,
        teacherId: res.trial.teacherId,
        courseName: res.trial.courseName,
        scheduledAt: res.trial.scheduledAt,
        responsibleId: res.trial.responsibleId,
      },
    });

    return NextResponse.json({ ok: true, trial: res.trial, warnings: res.warnings }, { status: 201 });
  } catch (error) {
    console.error('Create trial error:', error);
    return NextResponse.json({ error: 'Sinov darsini saqlashda xatolik yuz berdi' }, { status: 500 });
  }
}
