import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { findCopy, setCopyStatus, todayTashkent, toLoanItem } from '@/lib/library-service';
import { fail, guarded, requireLibrary } from '@/lib/library-http';

/** Skaner uchun: `id` — nusxa kodi (KT-000001) yoki id. Joriy qarz bilan birga qaytaradi. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return guarded(async () => {
    const a = await requireLibrary();
    if ('res' in a) return a.res;
    const { l } = a;
    if (!l.staff) return fail("Huquq yo'q", 403);
    const copy = await findCopy(prisma, l.centerId, decodeURIComponent(id));
    if (!copy) return fail('Nusxa topilmadi', 404);
    const loan = await prisma.libraryLoan.findFirst({
      where: { centerId: l.centerId, copyId: copy.id, returnedAt: null },
      include: { book: { select: { id: true, title: true, author: true } }, copy: { select: { code: true } }, student: { select: { id: true, fullName: true, studentCode: true } } },
    });
    return NextResponse.json({ copy: { id: copy.id, code: copy.code, status: copy.status, bookId: copy.bookId, title: copy.book.title }, loan: loan ? toLoanItem(loan, todayTashkent()) : null });
  });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return guarded(async () => {
    const a = await requireLibrary();
    if ('res' in a) return a.res;
    const { l } = a;
    if (!l.manage) return fail("Huquq yo'q", 403);
    const body = (await req.json().catch(() => null)) as { status?: unknown } | null;
    if (typeof body?.status !== 'string') return fail("Holat noto'g'ri", 400);
    const res = await setCopyStatus(l.centerId, id, body.status);
    audit(l.user, { section: 'students', action: 'UPDATE', entityType: 'LibraryCopy', entityId: id, summary: `Nusxa holati: ${body.status}` });
    return NextResponse.json(res);
  });
}
