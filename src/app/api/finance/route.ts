import { NextRequest, NextResponse } from 'next/server';
import { PaymentMethod } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { isMonthString, localMonthString, tashkentNow } from '@/lib/dates';
import { userInCenter } from '@/lib/tenant';

function monthRangeUtc(month: string) {
  const [y, m] = month.split('-').map(Number);
  // Toshkent (UTC+5) oy boshi va keyingi oy boshi UTC da
  const start = new Date(Date.UTC(y, m - 1, 1, -5, 0, 0, 0));
  const end = new Date(Date.UTC(y, m, 1, -5, 0, 0, 0));
  return { start, end };
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }

  if (!hasPermission(user.role, 'finance:view')) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const rawMonth = searchParams.get('month');
  const currentMonth = isMonthString(rawMonth)
    ? rawMonth
    : localMonthString(tashkentNow());
  const { start, end } = monthRangeUtc(currentMonth);

  const [payments, expenses, incomeAgg, expenseAgg, students, teachers] =
    await Promise.all([
      prisma.payment.findMany({
        where: { centerId: user.centerId, forMonth: currentMonth },
        orderBy: { paidAt: 'desc' },
        take: 100,
        include: {
          student: { select: { id: true, fullName: true, phone: true } },
        },
      }),
      prisma.expense.findMany({
        where: {
          centerId: user.centerId,
          spentAt: { gte: start, lt: end },
        },
        orderBy: { spentAt: 'desc' },
        take: 100,
        include: {
          teacher: { select: { id: true, fullName: true } },
        },
      }),
      prisma.payment.aggregate({
        where: { centerId: user.centerId, forMonth: currentMonth },
        _sum: { amount: true },
      }),
      prisma.expense.aggregate({
        where: {
          centerId: user.centerId,
          spentAt: { gte: start, lt: end },
        },
        _sum: { amount: true },
      }),
      prisma.user.findMany({
        where: { centerId: user.centerId, role: 'STUDENT', isActive: true },
        select: {
          id: true,
          fullName: true,
          phone: true,
          enrollments: {
            include: {
              group: {
                select: {
                  name: true,
                  course: { select: { name: true, monthlyFee: true } },
                },
              },
            },
          },
          studentPayments: {
            where: { forMonth: currentMonth },
            select: { amount: true, discount: true },
          },
        },
      }),
      prisma.user.findMany({
        where: { centerId: user.centerId, role: 'TEACHER', isActive: true },
        select: { id: true, fullName: true },
      }),
    ]);

  const totalIncome = incomeAgg._sum.amount ?? 0;
  const totalExpense = expenseAgg._sum.amount ?? 0;

  // Joriy oy uchun qarzdorlarni hisoblash
  const debtors = students
    .map((s) => {
      const expectedFee = s.enrollments.reduce(
        (sum, en) => sum + en.group.course.monthlyFee,
        0
      );
      const paidPlusDiscount = s.studentPayments.reduce(
        (sum, p) => sum + p.amount + p.discount,
        0
      );
      const debt = Math.max(0, expectedFee - paidPlusDiscount);
      return {
        id: s.id,
        fullName: s.fullName,
        phone: s.phone,
        expectedFee,
        paid: paidPlusDiscount,
        debt,
      };
    })
    .filter((d) => d.debt > 0);

  return NextResponse.json({
    month: currentMonth,
    summary: {
      totalIncome,
      totalExpense,
      netProfit: totalIncome - totalExpense,
      debtorsCount: debtors.length,
    },
    payments,
    expenses,
    debtors,
    students: students.map((s) => ({ id: s.id, fullName: s.fullName })),
    teachers,
  });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }

    if (!hasPermission(user.role, 'finance:manage')) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const body = await req.json();

    if (body.type === 'payment') {
      const studentId = String(body.studentId || '');
      const amount = Number(body.amount || 0);
      const discount = Number(body.discount || 0);
      const forMonth = isMonthString(body.forMonth)
        ? body.forMonth
        : localMonthString(tashkentNow());
      const method: PaymentMethod = [
        'CASH',
        'CARD',
        'PAYME',
        'CLICK',
        'TRANSFER',
      ].includes(body.method)
        ? body.method
        : 'CASH';
      const notes = body.notes ? String(body.notes).trim() : null;

      if (!studentId || !Number.isFinite(amount) || amount <= 0 || discount < 0) {
        return NextResponse.json(
          { error: "O'quvchi va to'lov summasini to'g'ri kiriting" },
          { status: 400 }
        );
      }

      if (!(await userInCenter(studentId, user.centerId, 'STUDENT'))) {
        return NextResponse.json(
          { error: "Tanlangan o'quvchi topilmadi" },
          { status: 400 }
        );
      }

      const payment = await prisma.payment.create({
        data: {
          centerId: user.centerId,
          branchId: user.branchId,
          studentId,
          amount: Math.round(amount),
          discount: discount > 0 ? Math.round(discount) : 0,
          method,
          forMonth,
          notes,
        },
        include: {
          student: { select: { id: true, fullName: true, phone: true } },
        },
      });

      return NextResponse.json({ payment }, { status: 201 });
    }

    if (body.type === 'expense') {
      const title = String(body.title || '').trim();
      const category = String(body.category || 'SALARY');
      const amount = Number(body.amount || 0);
      const teacherId = body.teacherId ? String(body.teacherId) : null;

      if (!title || !Number.isFinite(amount) || amount <= 0) {
        return NextResponse.json(
          { error: 'Xarajat nomi va summasini kiriting' },
          { status: 400 }
        );
      }

      if (
        category === 'SALARY' &&
        teacherId &&
        !(await userInCenter(teacherId, user.centerId, 'TEACHER'))
      ) {
        return NextResponse.json(
          { error: "Tanlangan o'qituvchi topilmadi" },
          { status: 400 }
        );
      }

      const expense = await prisma.expense.create({
        data: {
          centerId: user.centerId,
          branchId: user.branchId,
          teacherId: category === 'SALARY' ? teacherId : null,
          title,
          category,
          amount: Math.round(amount),
        },
        include: {
          teacher: { select: { id: true, fullName: true } },
        },
      });

      return NextResponse.json({ expense }, { status: 201 });
    }

    return NextResponse.json({ error: "Noto'g'ri tur" }, { status: 400 });
  } catch (error) {
    console.error('Finance POST error:', error);
    return NextResponse.json(
      { error: 'Moliyaviy amalni saqlashda xatolik' },
      { status: 500 }
    );
  }
}
