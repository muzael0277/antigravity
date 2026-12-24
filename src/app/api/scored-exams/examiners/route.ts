import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireExamAuth } from '@/lib/score-exam-http';

/** Nazoratchi tanlash uchun o'qituvchilar. O'qituvchining o'ziga ro'yxat kerak emas: u avtomatik tayinlanadi. */
export async function GET() {
  const a = await requireExamAuth('create');
  if ('res' in a) return a.res;
  const { actor } = a.auth;
  if (actor.role === 'TEACHER') return NextResponse.json({ choose: false, teachers: [] });
  const teachers = await prisma.user.findMany({
    where: { centerId: actor.centerId, role: 'TEACHER', isActive: true },
    select: { id: true, fullName: true },
    orderBy: { fullName: 'asc' },
  });
  return NextResponse.json({ choose: true, teachers });
}
