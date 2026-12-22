import { after, NextRequest, NextResponse } from 'next/server';
import type { LeadSource, LeadStatus, Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { normalizeUzPhone } from '@/lib/phone';
import { branchInCenter } from '@/lib/tenant';
import { LEGACY_SOURCES, LEGACY_STATUSES, STATUS_LABELS, normalizeTags, parseFollowUp, parseUtm, phoneTail, samePhone, type LegacySource } from '@/lib/lead-core';
import { LEAD_INCLUDE, createLeadCore, ensureLeadConfig, leadMeta, logActivity, moveStage, stageForStatus } from '@/lib/lead-service';
import { ensureLegacyTrials, syncTrialsFromLegacyLeadPatch } from '@/lib/trial-service';
import { onTrialRescheduled } from '@/lib/messages';

const clean = (v: unknown, max: number): string | null => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s ? s.slice(0, max) : null;
};

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'leads', 'view'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

  const centerId = user.centerId;
  const meta = await leadMeta(centerId);
  const sp = new URL(req.url).searchParams;
  const archived = sp.get('archived') === '1';
  const where: Prisma.LeadWhereInput = { centerId, archivedAt: archived ? { not: null } : null };
  const q = (sp.get('q') || '').trim().slice(0, 80);
  if (q) {
    const digits = q.replace(/\D/g, '');
    where.OR = [
      { fullName: { contains: q, mode: 'insensitive' } },
      { courseName: { contains: q, mode: 'insensitive' } },
      ...(digits.length >= 3 ? [{ phone: { contains: digits.slice(-9) } }] : []),
    ];
  }
  const stageId = sp.get('stageId');
  if (stageId) where.stageId = stageId;
  const sourceId = sp.get('sourceId');
  if (sourceId) where.sourceId = sourceId;
  const responsibleId = sp.get('responsibleId');
  if (responsibleId) where.responsibleId = responsibleId === 'none' ? null : responsibleId;
  const tag = (sp.get('tag') || '').trim();
  if (tag) where.tags = { has: tag };
  const followUp = sp.get('followUp');
  if (followUp === 'due') where.followUpAt = { lte: new Date() };
  else if (followUp === 'set') where.followUpAt = { not: null };

  const leads = await prisma.lead.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 1000,
    include: LEAD_INCLUDE,
  });
  const tagRows = await prisma.lead.findMany({ where: { centerId, archivedAt: null, NOT: { tags: { isEmpty: true } } }, select: { tags: true }, take: 2000 });
  const tags = [...new Set(tagRows.flatMap((r) => r.tags))].sort();
  const archivedCount = archived ? leads.length : await prisma.lead.count({ where: { centerId, archivedAt: { not: null } } });

  return NextResponse.json({
    leads,
    ...meta,
    tags,
    archivedCount,
    permissions: {
      create: await can(user, 'leads', 'create'),
      edit: await can(user, 'leads', 'edit'),
      archive: await can(user, 'leads', 'archive'),
      convert: await can(user, 'students', 'create'),
      settings: await can(user, 'settings', 'edit'),
    },
  });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    if (!(await can(user, 'leads', 'create'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    const centerId = user.centerId;

    const body = await req.json();
    const fullName = String(body.fullName || '').trim().slice(0, 120);
    const phoneRaw = String(body.phone || '').trim();
    if (!fullName || !phoneRaw) return NextResponse.json({ error: 'Mijoz ismi va telefon raqamini kiriting' }, { status: 400 });
    const phoneCheck = normalizeUzPhone(phoneRaw);
    if (!phoneCheck.ok) return NextResponse.json({ error: phoneCheck.error }, { status: 400 });

    const tags = body.tags !== undefined ? normalizeTags(body.tags) : { ok: true as const, data: [] as string[] };
    if (!tags.ok) return NextResponse.json({ error: tags.error }, { status: 400 });
    const fu = parseFollowUp(body, new Date());
    if (!fu.ok) return NextResponse.json({ error: fu.error }, { status: 400 });

    const branchId = body.branchId ? String(body.branchId) : user.branchId;
    if (branchId && !(await branchInCenter(branchId, centerId))) return NextResponse.json({ error: 'Tanlangan filial topilmadi' }, { status: 400 });
    let responsibleId: string | null = null;
    if (body.responsibleId) {
      const m = await prisma.user.findFirst({ where: { id: String(body.responsibleId), centerId, isActive: true }, select: { id: true } });
      if (!m) return NextResponse.json({ error: 'Mas\'ul xodim topilmadi' }, { status: 400 });
      responsibleId = m.id;
    }

    const res = await createLeadCore({
      centerId,
      branchId: branchId || null,
      fullName,
      phone: phoneCheck.value,
      courseName: clean(body.courseName, 120),
      notes: clean(body.notes, 2000),
      sourceId: body.sourceId ? String(body.sourceId) : null,
      legacySource: (LEGACY_SOURCES as readonly string[]).includes(body.source) ? (body.source as LegacySource) : 'INSTAGRAM',
      responsibleId,
      tags: tags.data,
      preferredTime: clean(body.preferredTime, 80),
      utm: parseUtm(body),
      actorId: user.id,
      channel: "qo'lda",
    });
    if (!res.created) {
      const d = res.duplicate;
      return NextResponse.json(
        { error: `Bu telefon raqam bilan lid allaqachon mavjud: ${d.fullName} (${d.archived ? 'arxivda' : STATUS_LABELS[d.status]})`, duplicateId: d.id },
        { status: 409 }
      );
    }
    if (fu.data.followUpAt) {
      await prisma.lead.update({ where: { id: res.lead.id }, data: { followUpAt: fu.data.followUpAt, followUpNote: fu.data.followUpNote ?? null } });
    }
    const lead = await prisma.lead.findUnique({ where: { id: res.lead.id }, include: LEAD_INCLUDE });
    audit(user, {
      section: 'leads',
      action: 'CREATE',
      entityType: 'Lead',
      entityId: res.lead.id,
      summary: `Lid qo'shildi: ${fullName}`,
      after: { fullName, phone: phoneCheck.value, courseName: lead?.courseName, source: lead?.source },
    });
    return NextResponse.json({ lead }, { status: 201 });
  } catch (error) {
    console.error('Create lead error:', error);
    return NextResponse.json({ error: "Lid qo'shishda xatolik yuz berdi" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    if (!(await can(user, 'leads', 'edit'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    const centerId = user.centerId;

    const body = await req.json();
    const id = String(body.id || '');
    if (!id) return NextResponse.json({ error: "Noto'g'ri ma'lumot" }, { status: 400 });
    await ensureLeadConfig(centerId);

    const old = await prisma.lead.findFirst({ where: { id, centerId }, include: { stage: { select: { name: true } } } });
    if (!old) return NextResponse.json({ error: 'Lid topilmadi' }, { status: 404 });

    // Arxivlash / tiklash alohida huquq talab qiladi
    if (body.archived !== undefined) {
      if (!(await can(user, 'leads', 'archive'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
      const archive = body.archived === true;
      if (archive !== !!old.archivedAt) {
        await prisma.lead.update({ where: { id }, data: archive ? { archivedAt: new Date(), archivedById: user.id } : { archivedAt: null, archivedById: null } });
        await logActivity(centerId, id, archive ? 'ARCHIVE' : 'RESTORE', archive ? 'Arxivlandi' : 'Arxivdan tiklandi', user.id);
        audit(user, { section: 'leads', action: archive ? 'ARCHIVE' : 'RESTORE', entityType: 'Lead', entityId: id, summary: `Lid ${archive ? 'arxivlandi' : 'tiklandi'}: ${old.fullName}` });
      }
      if (Object.keys(body).every((k) => k === 'id' || k === 'archived')) {
        return NextResponse.json({ ok: true, lead: await prisma.lead.findUnique({ where: { id }, include: LEAD_INCLUDE }) });
      }
    }
    if (old.archivedAt && body.archived !== false) return NextResponse.json({ error: 'Arxivdagi lidni avval tiklang' }, { status: 409 });

    const data: Prisma.LeadUncheckedUpdateInput = {};
    const changes: string[] = [];

    if (body.fullName !== undefined) {
      const fullName = String(body.fullName).trim();
      if (!fullName) return NextResponse.json({ error: 'Mijoz ismini kiriting' }, { status: 400 });
      data.fullName = fullName.slice(0, 120);
    }
    if (body.phone !== undefined) {
      const pc = normalizeUzPhone(body.phone);
      if (!pc.ok) return NextResponse.json({ error: pc.error }, { status: 400 });
      const tail = phoneTail(pc.value);
      const cands = await prisma.lead.findMany({ where: { centerId, id: { not: id }, phone: { endsWith: tail.slice(-1) } }, select: { fullName: true, phone: true } });
      const dup = cands.find((c) => samePhone(c.phone, pc.value));
      if (dup) return NextResponse.json({ error: `Bu telefon raqam boshqa lidda mavjud: ${dup.fullName}` }, { status: 409 });
      data.phone = pc.value;
    }
    if (body.courseName !== undefined) data.courseName = clean(body.courseName, 120);
    if (body.notes !== undefined) data.notes = clean(body.notes, 2000);
    if (body.preferredTime !== undefined) data.preferredTime = clean(body.preferredTime, 80);
    if (body.source !== undefined && (LEGACY_SOURCES as readonly string[]).includes(body.source)) {
      data.source = body.source as LeadSource;
      const sd = await prisma.leadSourceDef.findFirst({ where: { centerId, legacy: body.source }, orderBy: { position: 'asc' } });
      if (sd) data.sourceId = sd.id;
    }
    if (body.sourceId !== undefined) {
      if (body.sourceId === null || body.sourceId === '') data.sourceId = null;
      else {
        const sd = await prisma.leadSourceDef.findFirst({ where: { id: String(body.sourceId), centerId } });
        if (!sd) return NextResponse.json({ error: 'Manba topilmadi' }, { status: 400 });
        data.sourceId = sd.id;
        data.source = (sd.legacy as LeadSource | null) ?? 'OTHER';
      }
    }
    if (body.branchId !== undefined) {
      if (body.branchId) {
        if (!(await branchInCenter(String(body.branchId), centerId))) return NextResponse.json({ error: 'Tanlangan filial topilmadi' }, { status: 400 });
        data.branchId = String(body.branchId);
      } else data.branchId = null;
    }
    if (body.responsibleId !== undefined) {
      if (body.responsibleId) {
        const m = await prisma.user.findFirst({ where: { id: String(body.responsibleId), centerId, isActive: true }, select: { id: true, fullName: true } });
        if (!m) return NextResponse.json({ error: "Mas'ul xodim topilmadi" }, { status: 400 });
        data.responsibleId = m.id;
        if (m.id !== old.responsibleId) changes.push(`ASSIGN:Mas'ul: ${m.fullName}`);
      } else {
        data.responsibleId = null;
        if (old.responsibleId) changes.push("ASSIGN:Mas'ul olib tashlandi");
      }
    }
    if (body.tags !== undefined) {
      const t = normalizeTags(body.tags);
      if (!t.ok) return NextResponse.json({ error: t.error }, { status: 400 });
      data.tags = t.data;
      if (t.data.join('|') !== old.tags.join('|')) changes.push(`TAGS:Teglar: ${t.data.join(', ') || '—'}`);
    }
    const fu = parseFollowUp(body, new Date());
    if (!fu.ok) return NextResponse.json({ error: fu.error }, { status: 400 });
    if (fu.data.followUpAt !== undefined) {
      data.followUpAt = fu.data.followUpAt;
      changes.push(`FOLLOWUP:${fu.data.followUpAt ? `Eslatma: ${fu.data.followUpAt.toISOString().slice(0, 16).replace('T', ' ')}` : 'Eslatma olib tashlandi'}`);
    }
    if (fu.data.followUpNote !== undefined) data.followUpNote = fu.data.followUpNote;
    if (body.trialAt !== undefined) {
      await ensureLegacyTrials(centerId);
      if (body.trialAt === null || body.trialAt === '') {
        data.trialAt = null;
        data.trialGroupId = null;
        if (old.trialAt) changes.push('TRIAL:Sinov darsi bekor qilindi');
      } else {
        const d = new Date(String(body.trialAt));
        if (Number.isNaN(d.getTime())) return NextResponse.json({ error: "Sinov darsi vaqti noto'g'ri" }, { status: 400 });
        if (body.trialGroupId !== undefined) {
          if (body.trialGroupId) {
            const g = await prisma.group.findFirst({ where: { id: String(body.trialGroupId), centerId }, select: { id: true, name: true } });
            if (!g) return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 400 });
            data.trialGroupId = g.id;
          } else data.trialGroupId = null;
        }
        data.trialAt = d;
        changes.push(`TRIAL:Sinov darsi: ${d.toISOString().slice(0, 16).replace('T', ' ')}`);
      }
    } else if (body.trialGroupId !== undefined && old.trialAt) {
      await ensureLegacyTrials(centerId);
      if (body.trialGroupId) {
        const g = await prisma.group.findFirst({ where: { id: String(body.trialGroupId), centerId }, select: { id: true } });
        if (!g) return NextResponse.json({ error: 'Guruh topilmadi' }, { status: 400 });
        data.trialGroupId = g.id;
      } else data.trialGroupId = null;
    }

    // Bosqich: yangi usul (stageId) yoki eski usul (status)
    let moved: Awaited<ReturnType<typeof moveStage>> | null = null;
    if (body.stageId !== undefined) {
      moved = await moveStage(centerId, id, String(body.stageId), {
        lostReasonId: body.lostReasonId ? String(body.lostReasonId) : null,
        lostNote: typeof body.lostNote === 'string' ? body.lostNote : null,
        actorId: user.id,
      });
      if (!moved.ok) return NextResponse.json({ error: moved.error }, { status: moved.status });
    } else if (body.status !== undefined) {
      if (!(LEGACY_STATUSES as readonly string[]).includes(body.status)) return NextResponse.json({ error: "Noto'g'ri bosqich" }, { status: 400 });
      const st = await stageForStatus(centerId, body.status as LeadStatus);
      if (st && st.id !== old.stageId) {
        moved = await moveStage(centerId, id, st.id, {
          lostReasonId: body.lostReasonId ? String(body.lostReasonId) : null,
          lostNote: typeof body.lostNote === 'string' ? body.lostNote : 'Eski mijoz orqali rad etildi',
          actorId: user.id,
        });
        if (!moved.ok) return NextResponse.json({ error: moved.error }, { status: moved.status });
      }
    }

    if (Object.keys(data).length > 0) await prisma.lead.update({ where: { id }, data });
    if (body.trialAt !== undefined || (body.trialGroupId !== undefined && old.trialAt)) {
      const nextAt = data.trialAt !== undefined ? (data.trialAt as Date | null) : old.trialAt;
      const nextGrp = data.trialGroupId !== undefined ? (data.trialGroupId as string | null) : old.trialGroupId;
      await syncTrialsFromLegacyLeadPatch({
        centerId,
        leadId: id,
        trialAt: nextAt,
        trialGroupId: nextGrp,
        actorId: user.id,
      });
      after(() => onTrialRescheduled(centerId, id));
    }
    if (data.responsibleId !== undefined || data.followUpAt !== undefined || data.followUpNote !== undefined) {
      await prisma.trialLesson.updateMany({
        where: { centerId, leadId: id, status: 'SCHEDULED' },
        data: {
          ...(data.responsibleId !== undefined ? { responsibleId: data.responsibleId as string | null } : {}),
          ...(data.followUpAt !== undefined ? { followUpAt: data.followUpAt as Date | null } : {}),
          ...(data.followUpNote !== undefined ? { followUpNote: data.followUpNote as string | null } : {}),
        },
      });
    }
    for (const c of changes) {
      const i = c.indexOf(':');
      await logActivity(centerId, id, c.slice(0, i), c.slice(i + 1), user.id);
    }
    const plain = Object.keys(data).filter((k) => !['tags', 'followUpAt', 'followUpNote', 'responsibleId', 'trialAt', 'trialGroupId'].includes(k));
    if (plain.length > 0) await logActivity(centerId, id, 'EDIT', `O'zgartirildi: ${plain.join(', ')}`, user.id);

    const lead = await prisma.lead.findUnique({ where: { id }, include: LEAD_INCLUDE });
    audit(user, {
      section: 'leads',
      action: 'UPDATE',
      entityType: 'Lead',
      entityId: id,
      summary:
        lead && lead.status !== old.status
          ? `Lid bosqichi: ${old.fullName} — ${STATUS_LABELS[old.status]} → ${STATUS_LABELS[lead.status]}`
          : `Lid o'zgartirildi: ${lead?.fullName ?? old.fullName}`,
      before: { fullName: old.fullName, phone: old.phone, status: old.status, stageId: old.stageId, responsibleId: old.responsibleId },
      after: { fullName: lead?.fullName, phone: lead?.phone, status: lead?.status, stageId: lead?.stageId, responsibleId: lead?.responsibleId },
    });
    return NextResponse.json({ ok: true, lead });
  } catch (error) {
    console.error('Update lead error:', error);
    return NextResponse.json({ error: 'Lidni yangilashda xatolik' }, { status: 500 });
  }
}

/** Eski mijozlar uchun moslik: DELETE lidni arxivlaydi (o'chirmaydi). Butunlay o'chirish faqat arxivdagi lid uchun `?hard=1`. */
export async function DELETE(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    if (!(await can(user, 'leads', 'archive'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    const sp = new URL(req.url).searchParams;
    const id = sp.get('id') || '';
    const old = await prisma.lead.findFirst({ where: { id, centerId: user.centerId } });
    if (!old) return NextResponse.json({ error: 'Lid topilmadi' }, { status: 404 });
    if (sp.get('hard') === '1') {
      if (!old.archivedAt) return NextResponse.json({ error: "Avval lidni arxivlang" }, { status: 409 });
      await prisma.lead.delete({ where: { id } });
      audit(user, { section: 'leads', action: 'DELETE', entityType: 'Lead', entityId: id, summary: `Lid o'chirildi: ${old.fullName}`, before: { fullName: old.fullName, phone: old.phone, status: old.status } });
      return NextResponse.json({ ok: true, deleted: true });
    }
    if (!old.archivedAt) {
      await prisma.lead.update({ where: { id }, data: { archivedAt: new Date(), archivedById: user.id } });
      await logActivity(user.centerId, id, 'ARCHIVE', 'Arxivlandi', user.id);
      audit(user, { section: 'leads', action: 'ARCHIVE', entityType: 'Lead', entityId: id, summary: `Lid arxivlandi: ${old.fullName}` });
    }
    return NextResponse.json({ ok: true, archived: true });
  } catch (error) {
    console.error('Delete lead error:', error);
    return NextResponse.json({ error: 'Lidni arxivlashda xatolik' }, { status: 500 });
  }
}
