import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resetLoginPassword } from '@/lib/student-service';
import { auditStudentEvent, fail, requireManage, requireStudent, serverError } from '@/lib/student-http';

/**
 * Kirish kartasi: o'quvchiga YANGI bir martalik parol beradi (eski parol va ochiq sessiyalar bekor bo'ladi)
 * va chop etish uchun ma'lumotlarni qaytaradi. Parol faqat shu javobda ko'rinadi: bazada faqat xesh saqlanadi,
 * jurnalga yozilmaydi va javob keshlanmaydi. Mavjud parolni ko'rsatib bo'lmaydi (xesh), shuning uchun parolsiz
 * ("faqat login") kartani UI o'zi chop etadi. Huquq: `students edit`.
 */
export async function POST(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const r = await requireStudent(context.params, [['students', 'edit']]);
    if ('res' in r) return r.res;
    const { centerId, user, student } = r.ctx;
    const denied = await requireManage(user, 'edit');
    if (denied) return denied;

    const account = await prisma.user.findFirst({
      where: { id: student.id, centerId, role: 'STUDENT' },
      select: { phone: true, email: true, studentCode: true },
    });
    if (!account) return fail("O'quvchi topilmadi", 404);
    if (!account.phone && !account.email) {
      return fail("Kirish uchun telefon raqam yoki email kerak. Avval profilni to'ldiring", 400);
    }

    const password = await resetLoginPassword(centerId, student.id);
    if (!password) return fail("O'quvchi topilmadi", 404);

    auditStudentEvent(user, student.id, `Kirish kartasi berildi (yangi parol): ${student.fullName}`, {
      loginCard: 'issued',
    });
    return NextResponse.json(
      {
        password,
        fullName: student.fullName,
        studentCode: account.studentCode,
        login: { phone: account.phone, email: account.email },
        centerName: user.center?.name ?? '',
        // Hisob faolsiz bo'lsa karta bilan kirib bo'lmaydi: UI ogohlantiradi
        isActive: student.isActive,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    return serverError('Student login card', error);
  }
}
