import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { studentLibrary } from '@/lib/library-service';
import { fail, guarded, parentOwnsChild, requireLibrary } from '@/lib/library-http';

/** O'quvchi kutubxona profili (id = 'me' — o'quvchi o'zi). Xodim hammasini, ota-ona farzandini, o'quvchi faqat o'zini ko'radi. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return guarded(async () => {
    const a = await requireLibrary();
    if ('res' in a) return a.res;
    const { l } = a;
    if (!l.isStudent && !l.isParent && !l.staff) return fail("Huquq yo'q", 403);
    const studentId = id === 'me' && l.isStudent ? l.user.id : id;
    if (l.isStudent && studentId !== l.user.id) return fail('Topilmadi', 404);
    if (l.isParent && !(await parentOwnsChild(l, studentId))) return fail('Topilmadi', 404);
    const s = await prisma.user.findFirst({ where: { id: studentId, centerId: l.centerId, role: 'STUDENT' }, select: { id: true, fullName: true, studentCode: true } });
    if (!s) return fail('Topilmadi', 404);
    return NextResponse.json({ student: s, ...(await studentLibrary(l.centerId, studentId)) });
  });
}
