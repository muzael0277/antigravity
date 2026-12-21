import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { parseBookInput } from '@/lib/library-core';
import { todayTashkent, toLoanItem } from '@/lib/library-service';
import { fail, guarded, requireLibrary } from '@/lib/library-http';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return guarded(async () => {
    const a = await requireLibrary();
    if ('res' in a) return a.res;
    const { l } = a;
    const b = await prisma.libraryBook.findFirst({
      where: { id, centerId: l.centerId, ...(l.staff ? {} : { isActive: true }) },
      include: { category: { select: { id: true, name: true } }, copies: { orderBy: { code: 'asc' } } },
    });
    if (!b) return fail('Kitob topilmadi', 404);
    const branches = await prisma.branch.findMany({ where: { centerId: l.centerId }, select: { id: true, name: true } });
    const bn = new Map(branches.map((x) => [x.id, x.name]));
    let loans: ReturnType<typeof toLoanItem>[] = [];
    if (l.staff) {
      const rows = await prisma.libraryLoan.findMany({
        where: { centerId: l.centerId, bookId: id }, orderBy: { issuedAt: 'desc' }, take: 100,
        include: { book: { select: { id: true, title: true, author: true } }, copy: { select: { code: true } }, student: { select: { id: true, fullName: true, studentCode: true } } },
      });
      const today = todayTashkent();
      loans = rows.map((r) => toLoanItem(r, today));
    }
    return NextResponse.json({
      book: { id: b.id, title: b.title, author: b.author, isbn: b.isbn, publisher: b.publisher, year: b.year, language: b.language, description: b.description, isActive: b.isActive, category: b.category },
      // O'quvchiga nusxa kodlari va holati emas, faqat filial bo'yicha mavjud soni ko'rsatiladi
      copies: l.staff ? b.copies.map((c) => ({ id: c.id, code: c.code, status: c.status, note: c.note, branchId: c.branchId, branchName: c.branchId ? (bn.get(c.branchId) ?? null) : null })) : undefined,
      inventory: [...new Set(b.copies.map((c) => c.branchId))].map((bid) => ({ branchId: bid, branchName: bid ? (bn.get(bid) ?? null) : null, total: b.copies.filter((c) => c.branchId === bid && c.status !== 'RETIRED').length, available: b.copies.filter((c) => c.branchId === bid && c.status === 'AVAILABLE').length })),
      loans, canEdit: l.manage,
    });
  });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return guarded(async () => {
    const a = await requireLibrary();
    if ('res' in a) return a.res;
    const { l } = a;
    if (!l.manage) return fail("Huquq yo'q", 403);
    const book = await prisma.libraryBook.findFirst({ where: { id, centerId: l.centerId }, select: { id: true, title: true } });
    if (!book) return fail('Kitob topilmadi', 404);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return fail("So'rov noto'g'ri", 400);
    const v = parseBookInput(body, { partial: true });
    if (!v.ok) return fail(v.error, 400);
    if (v.value.categoryId && !(await prisma.libraryCategory.findFirst({ where: { id: v.value.categoryId, centerId: l.centerId }, select: { id: true } }))) return fail('Kategoriya topilmadi', 400);
    if (v.value.isbn && (await prisma.libraryBook.findFirst({ where: { centerId: l.centerId, isbn: v.value.isbn, id: { not: id } }, select: { id: true } }))) return fail('Bu ISBN bilan kitob allaqachon bor', 409);
    await prisma.libraryBook.update({ where: { id }, data: v.value });
    audit(l.user, { section: 'students', action: 'UPDATE', entityType: 'LibraryBook', entityId: id, summary: `Kitob tahrirlandi: ${v.value.title ?? book.title}` });
    return NextResponse.json({ ok: true });
  });
}
