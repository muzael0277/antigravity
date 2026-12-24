import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { getAccess } from '@/lib/permissions';
import { isMonth } from '@/lib/salary';
import { currentMonth, getAbsences } from '@/lib/salary-service';

/** Tabel: kelmagan o'qituvchilar va o'rinbosarlar */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await getAccess(user)).can('salaries', 'view')) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  const raw = new URL(req.url).searchParams.get('month');
  const absences = await getAbsences(user.centerId, isMonth(raw) ? raw : currentMonth());
  return NextResponse.json({
    absences,
    canMark: user.role === 'ADMIN' || user.role === 'MANAGER',
    canPrice: user.role === 'ADMIN' || user.role === 'ACCOUNTANT',
  });
}
