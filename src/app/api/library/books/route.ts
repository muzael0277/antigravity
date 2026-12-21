import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { parseBookInput, parseCopiesCount } from '@/lib/library-core';
import { addCopies } from '@/lib/library-service';
import { fail, guarded, requireLibrary } from '@/lib/library-http';

/** Katalog: qidiruv (nom/muallif/ISBN), kategoriya, filial bo'yicha mavjudlik. O'quvchi faqat faol kitoblarni ko'radi. */
export async function GET(req: NextRequest) {
  return guarded(async () => {
    const a = await requireLibrary();
    if ('res' in a) return a.res;
    const { l } = a;
    const sp = new URL(req.url).searchParams;
    const q = (sp.get('q') ?? '').trim().slice(0, 100);
    const categoryId = sp.get('categoryId');
    const branchId = sp.get('branchId');
    const onlyAvailable = sp.get('available') === '1';
    const books = await prisma.libraryBook.findMany({
      where: {
        centerId: l.centerId, ...(l.staff ? {} : { isActive: true }),
        ...(categoryId ? { categoryId } : {}),
        ...(q ? { OR: [{ title: { contains: q, mode: 'insensitive' } }, { author: { contains: q, mode: 'insensitive' } }, { isbn: { contains: q.replace(/[\s-]/g, '') } }] } : {}),
      },
      orderBy: { title: 'asc' }, take: 300,
      include: { category: { select: { id: true, name: true } }, copies: { where: { status: { not: 'RETIRED' }, ...(branchId ? { branchId } : {}) }, select: { status: true, branchId: true } } },
    });
    const items = books.map((b) => ({
      id: b.id, title: b.title, author: b.author, isbn: b.isbn, publisher: b.publisher, year: b.year, language: b.language, description: b.description, isActive: b.isActive,
      category: b.category, copies: b.copies.length, available: b.copies.filter((c) => c.status === 'AVAILABLE').length,
    })).filter((b) => !onlyAvailable || b.available > 0);
    return NextResponse.json({ items, canEdit: l.manage });
  });
}

export async function POST(req: NextRequest) {
  return guarded(async () => {
    const a = await requireLibrary();
    if ('res' in a) return a.res;
    const { l } = a;
    if (!l.manage) return fail("Huquq yo'q", 403);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return fail("So'rov noto'g'ri", 400);
    const v = parseBookInput(body);
    if (!v.ok) return fail(v.error, 400);
    const copies = body.copies === undefined ? 0 : parseCopiesCount(body.copies);
    if (copies === null) return fail("Nusxalar soni 1–50 bo'lsin", 400);
    if (v.value.categoryId && !(await prisma.libraryCategory.findFirst({ where: { id: v.value.categoryId, centerId: l.centerId }, select: { id: true } }))) return fail('Kategoriya topilmadi', 400);
    if (v.value.isbn && (await prisma.libraryBook.findFirst({ where: { centerId: l.centerId, isbn: v.value.isbn }, select: { id: true } }))) return fail('Bu ISBN bilan kitob allaqachon bor', 409);
    const book = await prisma.libraryBook.create({
      data: { centerId: l.centerId, title: v.value.title!, author: v.value.author ?? null, isbn: v.value.isbn ?? null, categoryId: v.value.categoryId ?? null, publisher: v.value.publisher ?? null, year: v.value.year ?? null, language: v.value.language ?? null, description: v.value.description ?? null },
    });
    let codes: string[] = [];
    if (copies > 0) codes = (await addCopies(l.centerId, book.id, typeof body.branchId === 'string' && body.branchId ? body.branchId : null, copies, null)).map((c) => c.code);
    audit(l.user, { section: 'students', action: 'CREATE', entityType: 'LibraryBook', entityId: book.id, summary: `Kitob qo'shildi: ${book.title} (${codes.length} nusxa)` });
    return NextResponse.json({ id: book.id, codes }, { status: 201 });
  });
}
