import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { isMonth } from '@/lib/salary';
import { getAccess } from '@/lib/permissions';
import { currentMonth, getPayroll } from '@/lib/salary-service';

/** Oylik ish haqi vedomosti. O'qituvchi faqat o'zining qatorini oladi. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }
  // Butun vedomost: "Ish haqi" ko'rish huquqi. O'qituvchi o'z qatorini doim ko'radi.
  const access = await getAccess(user);
  const viewAll = access.can('salaries', 'view');
  if (!viewAll && user.role !== 'TEACHER') {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }
  const raw = new URL(req.url).searchParams.get('month');
  const month = isMonth(raw) ? raw : currentMonth();
  try {
    const sheet = await getPayroll(
      user.centerId,
      month,
      viewAll ? {} : { userId: user.id }
    );
    return NextResponse.json({
      ...sheet,
      canManage: viewAll && access.can('salaries', 'create'),
      ownOnly: !viewAll,
    });
  } catch (error) {
    console.error('Salaries GET error:', error);
    return NextResponse.json({ error: 'Vedomostni hisoblashda xatolik' }, { status: 500 });
  }
}
