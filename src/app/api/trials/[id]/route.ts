import { after, NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { onTrialRescheduled } from '@/lib/messages';
import {
  TRIAL_STATUS_LABELS,
  parseRejectTrialInput,
  parseTrialResultInput,
  parseUpdateTrialInput,
} from '@/lib/trial-core';
import {
  cancelTrial,
  getTrialForCenter,
  markTrialResult,
  rejectTrialLead,
  reopenTrialLead,
  updateTrial,
} from '@/lib/trial-service';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'leads', 'view'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

  const { id } = await params;
  const trial = await getTrialForCenter(user.centerId, id, { id: user.id, role: user.role });
  if (!trial) return NextResponse.json({ error: 'Sinov darsi topilmadi' }, { status: 404 });
  return NextResponse.json({ trial });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    if (!(await can(user, 'leads', 'edit'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

    const { id } = await params;
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: "Noto'g'ri so'rov tanasi" }, { status: 400 });
    }

    const now = new Date();
    const action = body.action ? String(body.action) : 'update';

    if (action === 'result') {
      const parsed = parseTrialResultInput(body, now);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      const res = await markTrialResult({
        centerId: user.centerId,
        trialId: id,
        actorId: user.id,
        input: parsed.data,
        now,
      });
      if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
      audit(user, {
        section: 'leads',
        action: 'UPDATE',
        entityType: 'TrialLesson',
        entityId: id,
        summary: `Sinov darsi natijasi: ${res.trial.lead.fullName} — ${TRIAL_STATUS_LABELS[parsed.data.status]}`,
        after: { status: res.trial.status, resultNote: res.trial.resultNote, followUpAt: res.trial.followUpAt },
      });
      return NextResponse.json({ ok: true, trial: res.trial });
    }

    if (action === 'cancel') {
      const res = await cancelTrial({
        centerId: user.centerId,
        trialId: id,
        actorId: user.id,
        reason: typeof body.reason === 'string' ? body.reason : typeof body.resultNote === 'string' ? body.resultNote : null,
        now,
      });
      if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
      audit(user, {
        section: 'leads',
        action: 'UPDATE',
        entityType: 'TrialLesson',
        entityId: id,
        summary: `Sinov darsi bekor qilindi: ${res.trial.lead.fullName}`,
        after: { status: 'CANCELLED', resultNote: res.trial.resultNote },
      });
      return NextResponse.json({ ok: true, trial: res.trial });
    }

    if (action === 'reject') {
      const parsed = parseRejectTrialInput(body);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      const res = await rejectTrialLead({
        centerId: user.centerId,
        trialId: id,
        actorId: user.id,
        lostReasonId: parsed.data.lostReasonId,
        lostNote: parsed.data.lostNote,
        now,
      });
      if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
      audit(user, {
        section: 'leads',
        action: 'UPDATE',
        entityType: 'TrialLesson',
        entityId: id,
        summary: `Sinovdan keyin rad etildi: ${res.trial.lead.fullName}`,
        after: { leadStatus: res.trial.lead.status, lostReasonId: parsed.data.lostReasonId, lostNote: parsed.data.lostNote },
      });
      return NextResponse.json({ ok: true, trial: res.trial });
    }

    if (action === 'reopen') {
      const res = await reopenTrialLead({
        centerId: user.centerId,
        trialId: id,
        actorId: user.id,
        now,
      });
      if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
      audit(user, {
        section: 'leads',
        action: 'UPDATE',
        entityType: 'TrialLesson',
        entityId: id,
        summary: `Rad etilgan sinov lidi qayta ochildi: ${res.trial.lead.fullName}`,
        after: { leadStatus: res.trial.lead.status },
      });
      return NextResponse.json({ ok: true, trial: res.trial });
    }

    if (action === 'update') {
      const parsed = parseUpdateTrialInput(body, now, { isAdmin: user.role === 'ADMIN' });
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      const res = await updateTrial({
        centerId: user.centerId,
        trialId: id,
        actorId: user.id,
        input: parsed.data,
        now,
      });
      if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
      audit(user, {
        section: 'leads',
        action: 'UPDATE',
        entityType: 'TrialLesson',
        entityId: id,
        summary: `Sinov darsi tahrirlandi: ${res.trial.lead.fullName}`,
        after: {
          scheduledAt: res.trial.scheduledAt,
          groupId: res.trial.groupId,
          teacherId: res.trial.teacherId,
          courseName: res.trial.courseName,
          responsibleId: res.trial.responsibleId,
          followUpAt: res.trial.followUpAt,
        },
      });
      if (parsed.data.scheduledAt) {
        const centerId = user.centerId;
        after(() => onTrialRescheduled(centerId, res.trial.leadId));
      }
      return NextResponse.json({ ok: true, trial: res.trial, warnings: res.warnings });
    }

    return NextResponse.json({ error: "Noma'lum amal" }, { status: 400 });
  } catch (error) {
    console.error('Update trial error:', error);
    return NextResponse.json({ error: 'Sinov darsini yangilashda xatolik yuz berdi' }, { status: 500 });
  }
}
