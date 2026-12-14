import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { can, type Action } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { SalaryError, archiveRate, updateRate } from '@/lib/salary-service';

async function manager(action: Action) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return { error: NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 }) };
  }
  if (!(await can(user, 'salaries', action))) {
    return { error: NextResponse.json({ error: "Huquq yo'q" }, { status: 403 }) };
  }
  return { centerId: user.centerId, user };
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
    const auth = await manager('edit');
    if ('error' in auth) return auth.error;
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const before = await prisma.salaryRate.findFirst({ where: { id, centerId: auth.centerId } });
    const rate = await updateRate(auth.centerId, id, body);
    const after = await prisma.salaryRate.findFirst({ where: { id, centerId: auth.centerId } });
    audit(auth.user, {
      section: 'salaries',
      action: 'UPDATE',
      entityType: 'SalaryRate',
      entityId: id,
      summary: "Ish haqi stavkasi o'zgartirildi",
      before,
      after,
    });
    return NextResponse.json({ rate });
  } catch (error) {
    return fail(error, 'Salary rate PATCH error:');
  }
}

/** Arxivlash (stavka o'chirilmaydi; joriy oydan boshlab qo'llanilmaydi) */
export async function DELETE(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await manager('archive');
    if ('error' in auth) return auth.error;
    const { id } = await context.params;
    const rate = await archiveRate(auth.centerId, id);
    audit(auth.user, {
      section: 'salaries',
      action: 'ARCHIVE',
      entityType: 'SalaryRate',
      entityId: id,
      summary: 'Ish haqi stavkasi arxivlandi',
      before: { archivedAt: null },
      after: { archivedAt: new Date() },
    });
    return NextResponse.json({ rate });
  } catch (error) {
    return fail(error, 'Salary rate archive error:');
  }
}
