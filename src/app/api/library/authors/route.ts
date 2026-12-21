import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { guarded, requireLibrary } from '@/lib/library-http';

/** Mualliflar ro'yxati (faol kitoblardagi noyob muallif nomlari va kitoblar soni) */
export async function GET() {
  return guarded(async () => {
    const a = await requireLibrary();
    if ('res' in a) return a.res;
    const rows = await prisma.libraryBook.groupBy({ by: ['author'], where: { centerId: a.l.centerId, author: { not: null }, ...(a.l.staff ? {} : { isActive: true }) }, _count: { _all: true }, orderBy: { author: 'asc' }, take: 500 });
    return NextResponse.json({ authors: rows.map((r) => ({ name: r.author, books: r._count._all })) });
  });
}
