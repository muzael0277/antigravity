import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { canManageSalaries, canOpenPayroll, canViewAllPayroll, isMonth } from '@/lib/salary';
import { currentMonth, getPayroll } from '@/lib/salary-service';

/** Oylik ish haqi vedomosti. O'qituvchi faqat o'zining qatorini oladi. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }
  if (!canOpenPayroll(user.role)) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }
  const raw = new URL(req.url).searchParams.get('month');
  const month = isMonth(raw) ? raw : currentMonth();
  try {
    const sheet = await getPayroll(
      user.centerId,
      month,
      canViewAllPayroll(user.role) ? {} : { userId: user.id }
    );
    return NextResponse.json({
      ...sheet,
      canManage: canManageSalaries(user.role),
      ownOnly: !canViewAllPayroll(user.role),
    });
  } catch (error) {
    console.error('Salaries GET error:', error);
    return NextResponse.json({ error: 'Vedomostni hisoblashda xatolik' }, { status: 500 });
  }
}
