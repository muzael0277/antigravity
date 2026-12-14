import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { parseRateInput } from '@/lib/salary';
import { can, getAccess } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { SalaryError, createRate, listRates, rateOptions } from '@/lib/salary-service';

/** Stavkalar ro'yxati (?userId=&archived=1). O'qituvchi faqat o'zinikini ko'radi. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }
  const access = await getAccess(user);
  const all = access.can('salaries', 'view');
  if (!all && user.role !== 'TEACHER') {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }
  const sp = new URL(req.url).searchParams;
  const userId = all ? sp.get('userId') || undefined : user.id;
  const rates = await listRates(user.centerId, { userId, includeArchived: sp.get('archived') === '1' });
  const canManage = all && (access.can('salaries', 'create') || access.can('salaries', 'edit'));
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
    if (!(await can(user, 'salaries', 'create'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const body = await req.json().catch(() => ({}));
    const userId = String(body.userId || '');
    if (!userId) return NextResponse.json({ error: 'Xodimni tanlang' }, { status: 400 });
    const parsed = parseRateInput(body);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const rate = await createRate(user.centerId, user.id, userId, parsed.data);
    audit(user, {
      section: 'salaries',
      action: 'CREATE',
      entityType: 'SalaryRate',
      entityId: rate.id,
      summary: `Ish haqi stavkasi qo'shildi${rate.user ? `: ${rate.user.fullName}` : ''}`,
      after: { userId, ...parsed.data },
    });
    return NextResponse.json({ rate }, { status: 201 });
  } catch (error) {
    if (error instanceof SalaryError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Salary rate POST error:', error);
    return NextResponse.json({ error: 'Stavkani saqlashda xatolik' }, { status: 500 });
  }
}
