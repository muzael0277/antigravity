import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { reprintDocument } from '@/lib/document-service';
import { fail, guarded, origin, requireDocs } from '@/lib/document-http';

/** Qayta chop etish: saqlangan nusxadan (shablon keyin o'zgargan bo'lsa ham hujjat o'zgarmaydi) */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return guarded(async () => {
    const a = await requireDocs();
    if ('res' in a) return a.res;
    if (!a.d.view) return fail("Huquq yo'q", 403);
    const doc = await reprintDocument(a.d.centerId, id, origin(req));
    return NextResponse.json({ document: doc }, { headers: { 'Cache-Control': 'no-store' } });
  });
}

/** Bekor qilish / tiklash (`settings:edit`): hujjat o'chirilmaydi, QR tekshiruvida "bekor qilingan" chiqadi */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return guarded(async () => {
    const a = await requireDocs();
    if ('res' in a) return a.res;
    if (!a.d.admin) return fail("Huquq yo'q", 403);
    const body = (await req.json().catch(() => null)) as { revoked?: unknown } | null;
    if (typeof body?.revoked !== 'boolean') return fail("So'rov noto'g'ri", 400);
    const doc = await prisma.issuedDocument.findFirst({ where: { id, centerId: a.d.centerId }, select: { number: true } });
    if (!doc) return fail('Hujjat topilmadi', 404);
    await prisma.issuedDocument.update({ where: { id }, data: { revokedAt: body.revoked ? new Date() : null } });
    audit(a.d.user, { section: 'settings', action: 'UPDATE', entityType: 'IssuedDocument', entityId: id, summary: `Hujjat ${body.revoked ? 'bekor qilindi' : 'tiklandi'}: ${doc.number}` });
    return NextResponse.json({ ok: true });
  });
}
