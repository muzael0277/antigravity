import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { searchPaymentStudents } from '@/lib/payment-service';

/**
 * To'lov oynasi uchun o'quvchi qidirish: ism, telefon yoki o'quvchi ID'si bo'yicha, faqat o'z markazidan.
 * Har bir natijada balans (manfiy = qarz) va guruhlar bor, shuning uchun kassir to'g'ri odamni tanlaydi.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }
  if (!(await can(user, 'finance', 'view'))) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }
  const q = new URL(req.url).searchParams.get('q') || '';
  return NextResponse.json({ students: await searchPaymentStudents(user.centerId, q) });
}
