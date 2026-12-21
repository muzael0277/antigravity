import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { fail, guarded, requireLibrary } from '@/lib/library-http';

export async function GET() {
  return guarded(async () => {
    const a = await requireLibrary();
    if ('res' in a) return a.res;
    const cats = await prisma.libraryCategory.findMany({ where: { centerId: a.l.centerId }, orderBy: { name: 'asc' }, select: { id: true, name: true, _count: { select: { books: true } } } });
    return NextResponse.json({ categories: cats.map((c) => ({ id: c.id, name: c.name, books: c._count.books })) });
  });
}

export async function POST(req: NextRequest) {
  return guarded(async () => {
    const a = await requireLibrary();
    if ('res' in a) return a.res;
    if (!a.l.manage) return fail("Huquq yo'q", 403);
    const body = (await req.json().catch(() => null)) as { name?: unknown } | null;
    const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 60) : '';
    if (!name) return fail('Kategoriya nomini kiriting', 400);
    const dup = await prisma.libraryCategory.findFirst({ where: { centerId: a.l.centerId, name: { equals: name, mode: 'insensitive' } }, select: { id: true } });
    if (dup) return fail('Bunday kategoriya bor', 409);
    const c = await prisma.libraryCategory.create({ data: { centerId: a.l.centerId, name } });
    audit(a.l.user, { section: 'students', action: 'CREATE', entityType: 'LibraryCategory', entityId: c.id, summary: `Kutubxona kategoriyasi: ${name}` });
    return NextResponse.json({ id: c.id }, { status: 201 });
  });
}
