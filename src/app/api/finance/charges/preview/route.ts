import { NextResponse, connection } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { previewDueCharges } from '@/lib/billing-service';

/**
 * Hisoblashdan oldin ko'rish: "Muddati kelganlarni hisoblash" bosilsa yoziladigan hisoblar ro'yxati.
 * Hech narsa yozilmaydi (bir xil kod yo'li, quruq ishga tushirish). Huquq: hisob yaratish bilan bir xil.
 */
export async function GET() {
  // So'rov vaqtida bajariladi (sessiya cookie'siga bog'liq); try/catch ichida emas: Next build vaqtidagi to'xtatishni o'zi boshqaradi
  await connection();
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'finance', 'create'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    return NextResponse.json(await previewDueCharges(user.centerId));
  } catch (error) {
    console.error('Charges preview error:', error);
    return NextResponse.json({ error: "Oldindan ko'rishda xatolik yuz berdi" }, { status: 500 });
  }
}
