import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { computeTrialWarnings } from '@/lib/trial-service';

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'leads', 'view'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

  const sp = new URL(req.url).searchParams;
  const rawDate = sp.get('scheduledAt');
  if (!rawDate) return NextResponse.json({ warnings: [] });
  const scheduledAt = new Date(rawDate);
  if (Number.isNaN(scheduledAt.getTime())) {
    return NextResponse.json({ error: "Sinov darsi vaqti noto'g'ri" }, { status: 400 });
  }

  const groupId = sp.get('groupId')?.trim() || null;
  const teacherId = sp.get('teacherId')?.trim() || null;
  const excludeTrialId = sp.get('excludeId')?.trim() || undefined;

  if (groupId) {
    const g = await prisma.group.findFirst({ where: { id: groupId, centerId: user.centerId }, select: { id: true } });
    if (!g) return NextResponse.json({ error: 'Tanlangan guruh topilmadi' }, { status: 400 });
  }
  if (teacherId) {
    const t = await prisma.user.findFirst({
      where: { id: teacherId, centerId: user.centerId, role: 'TEACHER' },
      select: { id: true },
    });
    if (!t) return NextResponse.json({ error: "Tanlangan o'qituvchi topilmadi" }, { status: 400 });
  }

  const warnings = await computeTrialWarnings({
    centerId: user.centerId,
    scheduledAt,
    groupId,
    teacherId,
    excludeTrialId,
  });

  return NextResponse.json({ warnings });
}
