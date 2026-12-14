import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { canManageSalaries, canOpenPayroll, canViewAllPayroll, parseRateInput } from '@/lib/salary';
import { SalaryError, createRate, listRates, rateOptions } from '@/lib/salary-service';

/** Stavkalar ro'yxati (?userId=&archived=1). O'qituvchi faqat o'zinikini ko'radi. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }
  if (!canOpenPayroll(user.role)) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }
  const sp = new URL(req.url).searchParams;
  const all = canViewAllPayroll(user.role);
  const userId = all ? sp.get('userId') || undefined : user.id;
  const rates = await listRates(user.centerId, { userId, includeArchived: sp.get('archived') === '1' });
  const canManage = canManageSalaries(user.role);
  return NextResponse.json({
    rates,
    canManage,
    options: canManage ? await rateOptions(user.centerId) : null,
  });
}

/** Yangi stavka: { userId, type, amount | percent, groupId?, courseId?, minStudents?, maxStudents?, validFrom, validTo?, note? } */
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!canManageSalaries(user.role)) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const body = await req.json().catch(() => ({}));
    const userId = String(body.userId || '');
    if (!userId) return NextResponse.json({ error: 'Xodimni tanlang' }, { status: 400 });
    const parsed = parseRateInput(body);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const rate = await createRate(user.centerId, user.id, userId, parsed.data);
    return NextResponse.json({ rate }, { status: 201 });
  } catch (error) {
    if (error instanceof SalaryError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Salary rate POST error:', error);
    return NextResponse.json({ error: 'Stavkani saqlashda xatolik' }, { status: 500 });
  }
}
