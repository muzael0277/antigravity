import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { isMonth } from '@/lib/salary';
import { can } from '@/lib/permissions';
import { currentMonth, getPayrollDetail } from '@/lib/salary-service';

/** Xodimning oy bo'yicha tafsiloti: guruhlar bo'yicha hisob, to'lovlar, stavkalar */
export async function GET(req: NextRequest, context: { params: Promise<{ userId: string }> }) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }
  const { userId } = await context.params;
  const viewAll = await can(user, 'salaries', 'view');
  if (!viewAll && !(user.role === 'TEACHER' && userId === user.id)) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }
  const raw = new URL(req.url).searchParams.get('month');
  const month = isMonth(raw) ? raw : currentMonth();
  try {
    const detail = await getPayrollDetail(user.centerId, userId, month);
    if (!detail) return NextResponse.json({ error: 'Xodim topilmadi' }, { status: 404 });
    return NextResponse.json(detail);
  } catch (error) {
    console.error('Salary detail GET error:', error);
    return NextResponse.json({ error: 'Tafsilotni hisoblashda xatolik' }, { status: 500 });
  }
}
