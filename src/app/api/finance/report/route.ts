import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { isMonthString, localMonthString, tashkentNow } from '@/lib/dates';
import { getFinanceReport } from '@/lib/finance-report-service';

/**
 * Oylik moliyaviy hisobot: pul oqimi (kassa) va hisob-kitob (buxgalteriya) alohida, ular orasidagi
 * ko'prik va tekshiruvlar. Faqat o'qiydi. Ruxsat: moliyani ko'rish. Markaz sessiyadan olinadi.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }
  if (!(await can(user, 'finance', 'view'))) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }

  const raw = req.nextUrl.searchParams.get('month');
  const month = isMonthString(raw) ? raw : localMonthString(tashkentNow());
  try {
    return NextResponse.json(await getFinanceReport(user.centerId, month));
  } catch (error) {
    console.error('Finance report error:', error);
    return NextResponse.json({ error: 'Hisobotni tayyorlashda xatolik' }, { status: 500 });
  }
}
