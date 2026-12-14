import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { canManageSalaries } from '@/lib/salary';
import { SalaryError, archiveRate, updateRate } from '@/lib/salary-service';

async function manager() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return { error: NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 }) };
  }
  if (!canManageSalaries(user.role)) {
    return { error: NextResponse.json({ error: "Huquq yo'q" }, { status: 403 }) };
  }
  return { centerId: user.centerId };
}

function fail(error: unknown, label: string) {
  if (error instanceof SalaryError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(label, error);
  return NextResponse.json({ error: 'Stavkani saqlashda xatolik' }, { status: 500 });
}

/** Stavkani tahrirlash (yuborilmagan maydonlar o'zgarmaydi; xodim o'zgarmaydi) */
export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await manager();
    if ('error' in auth) return auth.error;
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const rate = await updateRate(auth.centerId, id, body);
    return NextResponse.json({ rate });
  } catch (error) {
    return fail(error, 'Salary rate PATCH error:');
  }
}

/** Arxivlash (stavka o'chirilmaydi; joriy oydan boshlab qo'llanilmaydi) */
export async function DELETE(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await manager();
    if ('error' in auth) return auth.error;
    const { id } = await context.params;
    const rate = await archiveRate(auth.centerId, id);
    return NextResponse.json({ rate });
  } catch (error) {
    return fail(error, 'Salary rate archive error:');
  }
}
