import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { fail, guarded, parseKind, requireDocs } from '@/lib/document-http';
import { DOC_LABELS } from '@/lib/document-core';

/** Berilgan hujjatlar tarixi: tur, qidiruv (raqam/ism). QR tokeni ro'yxatda ko'rsatilmaydi. */
export async function GET(req: NextRequest) {
  return guarded(async () => {
    const a = await requireDocs();
    if ('res' in a) return a.res;
    if (!a.d.view) return fail("Huquq yo'q", 403);
    const sp = new URL(req.url).searchParams;
    const kind = parseKind(sp.get('kind'));
    const q = (sp.get('q') ?? '').trim().slice(0, 80);
    const rows = await prisma.issuedDocument.findMany({
      where: { centerId: a.d.centerId, ...(kind ? { kind } : {}), ...(q ? { OR: [{ number: { contains: q.toUpperCase() } }, { holderName: { contains: q, mode: 'insensitive' } }] } : {}) },
      orderBy: { createdAt: 'desc' }, take: 200,
      select: { id: true, kind: true, number: true, title: true, holderName: true, revokedAt: true, printCount: true, createdAt: true },
    });
    return NextResponse.json({ items: rows.map((r) => ({ ...r, kindLabel: DOC_LABELS[r.kind as keyof typeof DOC_LABELS] ?? r.kind })), canRevoke: a.d.admin });
  });
}
