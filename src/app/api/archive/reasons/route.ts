import { NextRequest, NextResponse } from 'next/server';
import { fail, guarded, requireArchive } from '@/lib/archive-http';
import { isReasonKind } from '@/lib/archive-core';
import { createReason, listReasons } from '@/lib/archive-service';
import { audit } from '@/lib/audit';

/** Sabablar ro'yxati: har xodim tanlash uchun faol sabablarni oladi; nofaollar — faqat settings:edit */
export async function GET(req: NextRequest) {
  const a = await requireArchive();
  if ('res' in a) return a.res;
  const kind = new URL(req.url).searchParams.get('kind');
  if (!isReasonKind(kind)) return fail("Noto'g'ri tur", 400);
  const all = new URL(req.url).searchParams.get('all') === '1' && a.admin;
  return guarded(async () => NextResponse.json({ reasons: await listReasons(a.centerId, kind, all) }));
}

export async function POST(req: NextRequest) {
  const a = await requireArchive();
  if ('res' in a) return a.res;
  if (!a.admin) return fail("Huquq yo'q", 403);
  const body = (await req.json().catch(() => null)) as { kind?: unknown; name?: unknown } | null;
  if (!body || !isReasonKind(body.kind)) return fail("Noto'g'ri so'rov", 400);
  const kind = body.kind;
  return guarded(async () => {
    const reason = await createReason(a.centerId, kind, body.name);
    audit(a.user, { section: 'settings', action: 'CREATE', entityType: 'ReasonDef', entityId: reason.id, summary: `Sabab qo'shildi: ${reason.name}` });
    return NextResponse.json({ reason }, { status: 201 });
  });
}
