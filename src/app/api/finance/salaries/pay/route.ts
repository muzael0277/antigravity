import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { isMonth } from '@/lib/salary';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { SalaryError, paySalary } from '@/lib/salary-service';
import { isDateString } from '@/lib/dates';
import { MAX_MONEY, cleanText, parseMoney } from '@/lib/validate';

/**
 * Ish haqi to'lash: { userId, month, amount, paidOn?, note?, confirmOverpay? }.
 * SALARY xarajati yaratiladi (salaryMonth = month). Qoldiqdan ko'p bo'lsa 409 { overpay: true }.
 */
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
    const amount = parseMoney(body.amount);
    if (!userId) return NextResponse.json({ error: 'Xodimni tanlang' }, { status: 400 });
    if (!isMonth(body.month)) {
      return NextResponse.json({ error: "Qaysi oy uchun to'lanayotganini kiriting" }, { status: 400 });
    }
    if (amount === null) {
      return NextResponse.json(
        { error: `Summani to'g'ri kiriting (0 dan katta, ${MAX_MONEY.toLocaleString('ru-RU')} dan oshmasin)` },
        { status: 400 }
      );
    }
    if (body.paidOn && !isDateString(body.paidOn)) {
      return NextResponse.json({ error: "To'lov sanasi noto'g'ri" }, { status: 400 });
    }
    const result = await paySalary({
      centerId: user.centerId,
      actor: { id: user.id, branchId: user.branchId },
      userId,
      month: body.month,
      amount,
      paidOn: body.paidOn || null,
      note: cleanText(body.note, 150),
      confirmOverpay: body.confirmOverpay === true,
    });
    audit(user, {
      section: 'salaries',
      action: 'CREATE',
      entityType: 'Expense',
      entityId: result.expense.id,
      summary: `Ish haqi to'landi: ${result.expense.title}, ${amount.toLocaleString('ru-RU')} so'm`,
      after: { userId, month: body.month, amount, paidOn: body.paidOn || null, overpay: body.confirmOverpay === true },
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof SalaryError) {
      return NextResponse.json({ error: error.message, ...(error.extra ?? {}) }, { status: error.status });
    }
    console.error('Salary pay error:', error);
    return NextResponse.json({ error: "Ish haqini saqlashda xatolik" }, { status: 500 });
  }
}
