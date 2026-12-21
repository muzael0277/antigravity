import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { issueLoan, todayTashkent, toLoanItem } from '@/lib/library-service';
import { addDaysYmd } from '@/lib/library-core';
import { fail, guarded, requireLibrary } from '@/lib/library-http';

/** Qarzlar ro'yxati (xodim): status=open|overdue|returned, studentId, q */
export async function GET(req: NextRequest) {
  return guarded(async () => {
    const a = await requireLibrary();
    if ('res' in a) return a.res;
    const { l } = a;
    if (!l.staff) return fail("Huquq yo'q", 403);
    const sp = new URL(req.url).searchParams;
    const status = sp.get('status') ?? 'open';
    const today = todayTashkent();
    const studentId = sp.get('studentId');
    const q = (sp.get('q') ?? '').trim().slice(0, 100);
    const rows = await prisma.libraryLoan.findMany({
      where: {
        centerId: l.centerId, ...(studentId ? { studentId } : {}),
        ...(status === 'returned' ? { returnedAt: { not: null } } : status === 'overdue' ? { returnedAt: null, dueDate: { lt: today } } : status === 'open' ? { returnedAt: null } : {}),
        ...(q ? { OR: [{ book: { title: { contains: q, mode: 'insensitive' } } }, { student: { fullName: { contains: q, mode: 'insensitive' } } }, { student: { studentCode: { contains: q, mode: 'insensitive' } } }, { copy: { code: { contains: q.toUpperCase() } } }] } : {}),
      },
      orderBy: status === 'returned' ? { returnedAt: 'desc' } : { dueDate: 'asc' }, take: 300,
      include: { book: { select: { id: true, title: true, author: true } }, copy: { select: { code: true } }, student: { select: { id: true, fullName: true, studentCode: true } } },
    });
    const [open, overdue, dueSoon] = await Promise.all([
      prisma.libraryLoan.count({ where: { centerId: l.centerId, returnedAt: null } }),
      prisma.libraryLoan.count({ where: { centerId: l.centerId, returnedAt: null, dueDate: { lt: today } } }),
      prisma.libraryLoan.count({ where: { centerId: l.centerId, returnedAt: null, dueDate: { gte: today, lte: addDaysYmd(today, 1) } } }),
    ]);
    return NextResponse.json({ items: rows.map((r) => toLoanItem(r, today)), counts: { open, overdue, dueSoon }, canEdit: l.manage });
  });
}

/** Kitob berish: `copy` — kod (skaner) yoki id; `studentId`; ixtiyoriy `dueDate` */
export async function POST(req: NextRequest) {
  return guarded(async () => {
    const a = await requireLibrary();
    if ('res' in a) return a.res;
    const { l } = a;
    if (!l.manage) return fail("Huquq yo'q", 403);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body.copy !== 'string' || !body.copy.trim() || typeof body.studentId !== 'string') return fail("Nusxa va o'quvchini tanlang", 400);
    const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 200) : null;
    const loan = await issueLoan({ centerId: l.centerId, copyRef: body.copy, studentId: body.studentId, dueDate: body.dueDate, note, byId: l.user.id });
    audit(l.user, { section: 'students', action: 'CREATE', entityType: 'LibraryLoan', entityId: loan.id, summary: `Kitob berildi: ${loan.title} (${loan.code}) → muddat ${loan.dueDate}` });
    return NextResponse.json({ id: loan.id, dueDate: loan.dueDate, code: loan.code, title: loan.title }, { status: 201 });
  });
}
