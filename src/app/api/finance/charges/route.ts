import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { runDueCharges } from '@/lib/billing-service';

/** "Muddati kelganlarni hisoblash" tugmasi: faqat joriy markaz uchun, cron bilan bir xil mantiq */
export async function POST() {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'finance', 'create'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const result = await runDueCharges(user.centerId, 'BUTTON', user.id);
    audit(user, {
      section: 'finance',
      action: 'CREATE',
      entityType: 'ChargeRun',
      summary: 'Muddati kelgan hisoblar hisoblandi (tugma)',
      after: result,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error('Run charges error:', error);
    return NextResponse.json({ error: 'Hisoblashda xatolik yuz berdi' }, { status: 500 });
  }
}
