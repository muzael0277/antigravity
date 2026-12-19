import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { branchInCenter } from '@/lib/tenant';
import { API_SCOPES, generateApiKey, parseKeyInput } from '@/lib/lead-core';
import { ensureLeadConfig } from '@/lib/lead-service';

/** Lid qabul qilish API kalitlari (faqat `settings:edit`). Kalit faqat yaratilganda bir marta ko'rsatiladi. */
async function guard() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return { res: NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 }) };
  if (!(await can(user, 'settings', 'edit'))) return { res: NextResponse.json({ error: "Huquq yo'q" }, { status: 403 }) };
  return { user: user as typeof user & { centerId: string } };
}

export async function GET() {
  const g = await guard();
  if (!g.user) return g.res;
  const keys = await prisma.leadApiKey.findMany({
    where: { centerId: g.user.centerId },
    orderBy: { createdAt: 'desc' },
    select: { id: true, name: true, keyPrefix: true, scopes: true, branchId: true, sourceId: true, rateLimitPerMin: true, lastUsedAt: true, revokedAt: true, createdAt: true },
  });
  return NextResponse.json({ keys, scopes: API_SCOPES });
}

export async function POST(req: NextRequest) {
  const g = await guard();
  if (!g.user) return g.res;
  const { user } = g;
  const centerId = user.centerId;
  await ensureLeadConfig(centerId);
  const body = await req.json().catch(() => ({}));
  const p = parseKeyInput(body);
  if (!p.ok) return NextResponse.json({ error: p.error }, { status: 400 });
  let branchId: string | null = null;
  if (body.branchId) {
    if (!(await branchInCenter(String(body.branchId), centerId))) return NextResponse.json({ error: 'Filial topilmadi' }, { status: 400 });
    branchId = String(body.branchId);
  }
  let sourceId: string | null = null;
  if (body.sourceId) {
    const s = await prisma.leadSourceDef.findFirst({ where: { id: String(body.sourceId), centerId }, select: { id: true } });
    if (!s) return NextResponse.json({ error: 'Manba topilmadi' }, { status: 400 });
    sourceId = s.id;
  }
  const count = await prisma.leadApiKey.count({ where: { centerId, revokedAt: null } });
  if (count >= 20) return NextResponse.json({ error: "Faol kalitlar soni 20 tadan oshmasin" }, { status: 409 });
  const gen = generateApiKey();
  const row = await prisma.leadApiKey.create({
    data: { centerId, name: p.data.name, keyPrefix: gen.prefix, keyHash: gen.hash, scopes: [...API_SCOPES], rateLimitPerMin: p.data.rateLimitPerMin, branchId, sourceId, createdById: user.id },
    select: { id: true, name: true, keyPrefix: true, scopes: true, rateLimitPerMin: true, createdAt: true },
  });
  audit(user, { section: 'settings', action: 'CREATE', entityType: 'LeadApiKey', entityId: row.id, summary: `Lid API kaliti yaratildi: ${row.name}` });
  return NextResponse.json({ ok: true, key: gen.key, item: row }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
}

/** Kalitni bekor qilish (qaytarib bo'lmaydi; yozuv audit uchun saqlanadi) */
export async function DELETE(req: NextRequest) {
  const g = await guard();
  if (!g.user) return g.res;
  const id = new URL(req.url).searchParams.get('id') || '';
  const { count } = await prisma.leadApiKey.updateMany({ where: { id, centerId: g.user.centerId, revokedAt: null }, data: { revokedAt: new Date() } });
  if (count === 0) return NextResponse.json({ error: 'Kalit topilmadi' }, { status: 404 });
  audit(g.user, { section: 'settings', action: 'DELETE', entityType: 'LeadApiKey', entityId: id, summary: 'Lid API kaliti bekor qilindi' });
  return NextResponse.json({ ok: true });
}
