import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { branchInCenter } from '@/lib/tenant';
import { isValidSlug, parseFormConfig } from '@/lib/lead-core';
import { ensureLeadConfig } from '@/lib/lead-service';

/** Ommaviy lid formalari boshqaruvi (faqat `settings:edit`). Forma manzili: /f/<slug> */
async function guard() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return { res: NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 }) };
  if (!(await can(user, 'settings', 'edit'))) return { res: NextResponse.json({ error: "Huquq yo'q" }, { status: 403 }) };
  return { user: user as typeof user & { centerId: string } };
}

const txt = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

function slugFromName(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
  return `${base.length >= 2 ? base : 'forma'}-${randomBytes(3).toString('hex')}`;
}

export async function GET() {
  const g = await guard();
  if (!g.user) return g.res;
  const forms = await prisma.leadForm.findMany({ where: { centerId: g.user.centerId }, orderBy: { createdAt: 'desc' } });
  return NextResponse.json({ forms });
}

export async function POST(req: NextRequest) {
  const g = await guard();
  if (!g.user) return g.res;
  const { user } = g;
  const centerId = user.centerId;
  await ensureLeadConfig(centerId);
  const body = await req.json().catch(() => ({}));
  const name = txt(body.name, 80);
  if (!name) return NextResponse.json({ error: 'Forma nomini kiriting' }, { status: 400 });
  const cfg = parseFormConfig(body.config);
  if (!cfg.ok) return NextResponse.json({ error: cfg.error }, { status: 400 });
  const slug = body.slug ? String(body.slug).trim().toLowerCase() : slugFromName(name);
  if (!isValidSlug(slug)) return NextResponse.json({ error: "Manzil 3–40 belgi: kichik lotin harf, raqam va tire" }, { status: 400 });
  const data = await refs(body, centerId);
  if ('error' in data) return NextResponse.json({ error: data.error }, { status: 400 });
  try {
    const form = await prisma.leadForm.create({
      data: { centerId, name, slug, title: txt(body.title, 120), description: txt(body.description, 500), thanksText: txt(body.thanksText, 300), config: cfg.data as unknown as Prisma.InputJsonValue, ...data },
    });
    audit(user, { section: 'settings', action: 'CREATE', entityType: 'LeadForm', entityId: form.id, summary: `Lid formasi yaratildi: ${name}` });
    return NextResponse.json({ ok: true, form }, { status: 201 });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return NextResponse.json({ error: 'Bu manzil band' }, { status: 409 });
    console.error('Create lead form error:', e);
    return NextResponse.json({ error: 'Saqlashda xatolik' }, { status: 500 });
  }
}

async function refs(body: Record<string, unknown>, centerId: string): Promise<{ branchId?: string | null; sourceId?: string | null } | { error: string }> {
  const out: { branchId?: string | null; sourceId?: string | null } = {};
  if (body.branchId !== undefined) {
    if (body.branchId) {
      if (!(await branchInCenter(String(body.branchId), centerId))) return { error: 'Filial topilmadi' };
      out.branchId = String(body.branchId);
    } else out.branchId = null;
  }
  if (body.sourceId !== undefined) {
    if (body.sourceId) {
      const s = await prisma.leadSourceDef.findFirst({ where: { id: String(body.sourceId), centerId }, select: { id: true } });
      if (!s) return { error: 'Manba topilmadi' };
      out.sourceId = s.id;
    } else out.sourceId = null;
  }
  return out;
}

export async function PATCH(req: NextRequest) {
  const g = await guard();
  if (!g.user) return g.res;
  const { user } = g;
  const centerId = user.centerId;
  const body = await req.json().catch(() => ({}));
  const id = String(body.id || '');
  const cur = await prisma.leadForm.findFirst({ where: { id, centerId } });
  if (!cur) return NextResponse.json({ error: 'Forma topilmadi' }, { status: 404 });
  const data: Prisma.LeadFormUncheckedUpdateInput = {};
  if (body.name !== undefined) {
    const n = txt(body.name, 80);
    if (!n) return NextResponse.json({ error: 'Forma nomini kiriting' }, { status: 400 });
    data.name = n;
  }
  if (body.title !== undefined) data.title = txt(body.title, 120);
  if (body.description !== undefined) data.description = txt(body.description, 500);
  if (body.thanksText !== undefined) data.thanksText = txt(body.thanksText, 300);
  if (body.isActive !== undefined) data.isActive = body.isActive === true;
  if (body.config !== undefined) {
    const cfg = parseFormConfig(body.config);
    if (!cfg.ok) return NextResponse.json({ error: cfg.error }, { status: 400 });
    data.config = cfg.data as unknown as Prisma.InputJsonValue;
  }
  const r = await refs(body, centerId);
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 });
  Object.assign(data, r);
  await prisma.leadForm.update({ where: { id }, data });
  audit(user, { section: 'settings', action: 'UPDATE', entityType: 'LeadForm', entityId: id, summary: `Lid formasi o'zgartirildi: ${cur.name}` });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const g = await guard();
  if (!g.user) return g.res;
  const id = new URL(req.url).searchParams.get('id') || '';
  const { count } = await prisma.leadForm.deleteMany({ where: { id, centerId: g.user.centerId } });
  if (count === 0) return NextResponse.json({ error: 'Forma topilmadi' }, { status: 404 });
  audit(g.user, { section: 'settings', action: 'DELETE', entityType: 'LeadForm', entityId: id, summary: "Lid formasi o'chirildi" });
  return NextResponse.json({ ok: true });
}
