import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { parseNameInput, parseStageInput, stageRemovalBlock } from '@/lib/lead-core';
import { ensureLeadConfig } from '@/lib/lead-service';

/** Bosqich / manba / rad etish sabablari sozlamalari (faqat `settings:edit`). `kind` = stages | sources | reasons */
const KINDS = ['stages', 'sources', 'reasons'] as const;
type Kind = (typeof KINDS)[number];
const LABEL: Record<Kind, string> = { stages: 'Bosqich', sources: 'Manba', reasons: 'Rad etish sababi' };

async function guard(kind: string) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return { res: NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 }) };
  if (!(await can(user, 'settings', 'edit'))) return { res: NextResponse.json({ error: "Huquq yo'q" }, { status: 403 }) };
  if (!(KINDS as readonly string[]).includes(kind)) return { res: NextResponse.json({ error: 'Topilmadi' }, { status: 404 }) };
  return { user: user as typeof user & { centerId: string }, kind: kind as Kind };
}

const dupError = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002'
    ? NextResponse.json({ error: 'Bu nom allaqachon mavjud' }, { status: 409 })
    : null;

export async function POST(req: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  const g = await guard((await params).kind);
  if (!g.user) return g.res;
  const { user, kind } = g;
  await ensureLeadConfig(user.centerId);
  const body = await req.json().catch(() => ({}));
  try {
    let row: { id: string };
    if (kind === 'stages') {
      const p = parseStageInput(body, false);
      if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 });
      const max = await prisma.leadStage.aggregate({ where: { centerId: user.centerId }, _max: { position: true } });
      row = await prisma.leadStage.create({
        data: { centerId: user.centerId, name: p.data.name!, baseStatus: p.data.baseStatus!, color: p.data.color ?? 'neutral', position: p.data.position ?? (max._max.position ?? -1) + 1 },
      });
    } else {
      const p = parseNameInput(body, LABEL[kind], false);
      if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 });
      if (kind === 'sources') {
        const max = await prisma.leadSourceDef.aggregate({ where: { centerId: user.centerId }, _max: { position: true } });
        row = await prisma.leadSourceDef.create({ data: { centerId: user.centerId, name: p.data.name!, position: p.data.position ?? (max._max.position ?? -1) + 1 } });
      } else {
        const max = await prisma.leadLostReason.aggregate({ where: { centerId: user.centerId }, _max: { position: true } });
        row = await prisma.leadLostReason.create({ data: { centerId: user.centerId, name: p.data.name!, position: p.data.position ?? (max._max.position ?? -1) + 1 } });
      }
    }
    audit(user, { section: 'settings', action: 'CREATE', entityType: `Lead${kind}`, entityId: row.id, summary: `${LABEL[kind]} qo'shildi: ${String(body.name).slice(0, 60)}` });
    return NextResponse.json({ ok: true, item: row }, { status: 201 });
  } catch (e) {
    const d = dupError(e);
    if (d) return d;
    console.error('Lead settings create error:', e);
    return NextResponse.json({ error: 'Saqlashda xatolik' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  const g = await guard((await params).kind);
  if (!g.user) return g.res;
  const { user, kind } = g;
  const centerId = user.centerId;
  const body = await req.json().catch(() => ({}));
  const id = String(body.id || '');
  if (!id) return NextResponse.json({ error: "Noto'g'ri ma'lumot" }, { status: 400 });
  try {
    if (kind === 'stages') {
      const p = parseStageInput(body, true);
      if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 });
      const stages = await prisma.leadStage.findMany({ where: { centerId } });
      const cur = stages.find((s) => s.id === id);
      if (!cur) return NextResponse.json({ error: 'Bosqich topilmadi' }, { status: 404 });
      const leadCount = await prisma.lead.count({ where: { centerId, stageId: id } });
      const deactivating = p.data.isActive === false && cur.isActive;
      const changingBase = p.data.baseStatus !== undefined && p.data.baseStatus !== cur.baseStatus;
      if (leadCount > 0 && changingBase) return NextResponse.json({ error: `Bu bosqichda ${leadCount} ta lid bor: turini o'zgartirib bo'lmaydi` }, { status: 409 });
      if (deactivating || changingBase) {
        // Faol bosqichlar ro'yxatidan chiqayotgan bo'lsa: lidi bo'lmasligi va turi bo'yicha kamida bittasi qolishi shart
        const block = deactivating
          ? stageRemovalBlock(stages, id, leadCount)
          : stageRemovalBlock(stages, id, 0);
        if (block) return NextResponse.json({ error: block }, { status: 409 });
      }
      await prisma.leadStage.update({ where: { id }, data: p.data });
    } else {
      const p = parseNameInput(body, LABEL[kind], true);
      if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 });
      const model = kind === 'sources' ? prisma.leadSourceDef : prisma.leadLostReason;
      const { count } = await (model as typeof prisma.leadLostReason).updateMany({ where: { id, centerId }, data: p.data });
      if (count === 0) return NextResponse.json({ error: 'Topilmadi' }, { status: 404 });
    }
    audit(user, { section: 'settings', action: 'UPDATE', entityType: `Lead${kind}`, entityId: id, summary: `${LABEL[kind]} o'zgartirildi`, after: { name: body.name, isActive: body.isActive } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const d = dupError(e);
    if (d) return d;
    console.error('Lead settings update error:', e);
    return NextResponse.json({ error: 'Saqlashda xatolik' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  const g = await guard((await params).kind);
  if (!g.user) return g.res;
  const { user, kind } = g;
  const centerId = user.centerId;
  const id = new URL(req.url).searchParams.get('id') || '';
  if (!id) return NextResponse.json({ error: "Noto'g'ri ma'lumot" }, { status: 400 });
  try {
    if (kind === 'stages') {
      const stages = await prisma.leadStage.findMany({ where: { centerId } });
      const leadCount = await prisma.lead.count({ where: { centerId, stageId: id } });
      const block = stageRemovalBlock(stages, id, leadCount);
      if (block) return NextResponse.json({ error: block }, { status: block === 'Bosqich topilmadi' ? 404 : 409 });
      await prisma.leadStage.delete({ where: { id } });
    } else if (kind === 'sources') {
      const used = await prisma.lead.count({ where: { centerId, sourceId: id } });
      if (used > 0) return NextResponse.json({ error: `Bu manbada ${used} ta lid bor: o'chirmasdan, faolsizlantiring` }, { status: 409 });
      const { count } = await prisma.leadSourceDef.deleteMany({ where: { id, centerId } });
      if (count === 0) return NextResponse.json({ error: 'Topilmadi' }, { status: 404 });
    } else {
      const used = await prisma.lead.count({ where: { centerId, lostReasonId: id } });
      if (used > 0) return NextResponse.json({ error: `Bu sabab ${used} ta lidda ishlatilgan: o'chirmasdan, faolsizlantiring` }, { status: 409 });
      const { count } = await prisma.leadLostReason.deleteMany({ where: { id, centerId } });
      if (count === 0) return NextResponse.json({ error: 'Topilmadi' }, { status: 404 });
    }
    audit(user, { section: 'settings', action: 'DELETE', entityType: `Lead${kind}`, entityId: id, summary: `${LABEL[kind]} o'chirildi` });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('Lead settings delete error:', e);
    return NextResponse.json({ error: "O'chirishda xatolik" }, { status: 500 });
  }
}
