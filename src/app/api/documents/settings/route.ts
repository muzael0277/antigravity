import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { getDocSettings } from '@/lib/document-service';
import { fail, guarded, requireDocs } from '@/lib/document-http';

/** Direktor F.I.Sh. (hujjatlarda imzo yonida). Logo alohida: /api/documents/logo */
export async function PUT(req: NextRequest) {
  return guarded(async () => {
    const a = await requireDocs();
    if ('res' in a) return a.res;
    if (!a.d.admin) return fail("Huquq yo'q", 403);
    const body = (await req.json().catch(() => null)) as { directorName?: unknown } | null;
    if (typeof body?.directorName !== 'string') return fail("So'rov noto'g'ri", 400);
    const cur = await getDocSettings(a.d.centerId);
    const next = { logoPath: cur.logoPath, directorName: body.directorName.trim().slice(0, 80) || null };
    await prisma.center.update({ where: { id: a.d.centerId }, data: { documentSettings: next } });
    audit(a.d.user, { section: 'settings', action: 'UPDATE', entityType: 'Center', entityId: a.d.centerId, summary: 'Hujjat sozlamasi: direktor' });
    return NextResponse.json({ ok: true });
  });
}
