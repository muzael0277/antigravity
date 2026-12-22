import { connection, NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, serverError } from '@/lib/student-http';

const LIMIT = 6;

/** Ctrl+K qidiruvi: o'quvchi, guruh va lidlar. Har bir tur faqat o'z bo'limini ko'rish huquqi borga chiqadi. */
export async function GET(req: NextRequest) {
  await connection();
  try {
    const auth = await requireAuth([['students', 'view'], ['groups', 'view'], ['leads', 'view']]);
    if ('res' in auth) return auth.res;
    const { user, centerId, access } = auth.ctx;

    const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 60);
    if (q.length < 2) return NextResponse.json({ items: [] });

    const name = { contains: q, mode: 'insensitive' as const };
    const digits = q.replace(/\D/g, '');
    // Telefon bo'yicha faqat raqam yozilganda qidiriladi ("Ali 2" kabi so'rovda emas)
    const phone = digits.length >= 3 && !/[^\d\s()+-]/.test(q) ? [{ phone: { contains: digits } }] : [];

    const [students, groups, leads] = await Promise.all([
      access.can('students', 'view')
        ? prisma.user.findMany({
            where: { centerId, role: 'STUDENT', OR: [{ fullName: name }, { studentCode: name }, ...phone] },
            orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }],
            take: LIMIT,
            select: { id: true, fullName: true, studentCode: true, phone: true },
          })
        : [],
      access.can('groups', 'view')
        ? prisma.group.findMany({
            where: {
              centerId,
              name,
              ...(user.role === 'TEACHER' ? { OR: [{ teacherId: user.id }, { assistantTeacherId: user.id }] } : {}),
            },
            orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
            take: LIMIT,
            select: { id: true, name: true, course: { select: { name: true } } },
          })
        : [],
      access.can('leads', 'view')
        ? prisma.lead.findMany({
            where: { centerId, archivedAt: null, OR: [{ fullName: name }, ...phone] },
            orderBy: { createdAt: 'desc' },
            take: LIMIT,
            select: { id: true, fullName: true, phone: true },
          })
        : [],
    ]);

    return NextResponse.json({
      items: [
        ...students.map((s) => ({ type: 'student', href: `/dashboard/students/${s.id}`, label: s.fullName, hint: s.studentCode || s.phone || '' })),
        ...groups.map((g) => ({ type: 'group', href: `/dashboard/groups/${g.id}`, label: g.name, hint: g.course?.name ?? '' })),
        ...leads.map((l) => ({ type: 'lead', href: `/dashboard/leads?lead=${l.id}`, label: l.fullName, hint: l.phone })),
      ],
    });
  } catch (error) {
    return serverError('Search', error);
  }
}
