import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireTaskActor } from '@/lib/staff-task-http';

const STAFF_ROLES = ['ADMIN', 'MANAGER', 'RECEPTION', 'MARKETER', 'ACCOUNTANT', 'TEACHER'] as const;

/** Forma uchun: xodimlar (rahbar — hammasi, boshqalar — faqat o'zi), guruhlar; `?q=` bilan o'quvchi/lid qidiruvi. */
export async function GET(req: NextRequest) {
  const a = await requireTaskActor();
  if ('res' in a) return a.res;
  const { actor } = a;
  const q = (new URL(req.url).searchParams.get('q') || '').trim().slice(0, 60);
  const [staff, groups, students, leads] = await Promise.all([
    prisma.user.findMany({
      where: { centerId: actor.centerId, isActive: true, role: { in: [...STAFF_ROLES] }, ...(actor.manage ? {} : { id: actor.id }) },
      select: { id: true, fullName: true, role: true },
      orderBy: { fullName: 'asc' },
      take: 300,
    }),
    prisma.group.findMany({ where: { centerId: actor.centerId }, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: 300 }),
    q.length >= 2
      ? prisma.user.findMany({
          where: { centerId: actor.centerId, role: 'STUDENT', OR: [{ fullName: { contains: q, mode: 'insensitive' } }, { studentCode: { contains: q, mode: 'insensitive' } }] },
          select: { id: true, fullName: true, studentCode: true }, take: 8,
        })
      : [],
    q.length >= 2
      ? prisma.lead.findMany({
          where: { centerId: actor.centerId, OR: [{ fullName: { contains: q, mode: 'insensitive' } }, { phone: { contains: q } }] },
          select: { id: true, fullName: true, phone: true }, take: 8,
        })
      : [],
  ]);
  return NextResponse.json({ me: actor.id, manage: actor.manage, staff, groups, students, leads });
}
