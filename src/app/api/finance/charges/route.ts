import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { runDueCharges } from '@/lib/billing-service';

/** "Muddati kelganlarni hisoblash" tugmasi: faqat joriy markaz uchun, cron bilan bir xil mantiq */
export async function POST() {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!hasPermission(user.role, 'finance:manage')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const result = await runDueCharges(user.centerId, 'BUTTON', user.id);
    return NextResponse.json(result);
  } catch (error) {
    console.error('Run charges error:', error);
    return NextResponse.json({ error: 'Hisoblashda xatolik yuz berdi' }, { status: 500 });
  }
}
