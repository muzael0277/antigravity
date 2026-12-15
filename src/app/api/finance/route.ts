import { NextRequest, NextResponse, after } from 'next/server';
import { onPaymentCreated } from '@/lib/messages';
import { PaymentMethod } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { isMonthString, localMonthString, tashkentNow, todayRangeUtc } from '@/lib/dates';
import { userInCenter } from '@/lib/tenant';
import { MAX_MONEY, parseMoney } from '@/lib/validate';
import { debtSummary } from '@/lib/billing-service';
import { ensureReceipt, receiptForPrint } from '@/lib/receipts';

const EXPENSE_CATEGORIES = ['SALARY', 'RENT', 'MARKETING', 'OTHER'];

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

  if (!(await can(user, 'finance', 'view'))) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const rawMonth = searchParams.get('month');
  const currentMonth = isMonthString(rawMonth)
    ? rawMonth
    : localMonthString(tashkentNow());
  const { start, end } = monthRangeUtc(currentMonth);

  const [payments, expenses, incomeAgg, expenseAgg, students, teachers, debt] =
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
        _sum: { amount: true, refundedAmount: true },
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
        select: { id: true, fullName: true },
        orderBy: { fullName: 'asc' },
      }),
      prisma.user.findMany({
        where: { centerId: user.centerId, role: 'TEACHER', isActive: true },
        select: { id: true, fullName: true },
      }),
      debtSummary(user.centerId, 100),
    ]);

  // Qaytarilgan to'lovlar kirimdan ayriladi
  const totalIncome = (incomeAgg._sum.amount ?? 0) - (incomeAgg._sum.refundedAmount ?? 0);
  const totalExpense = expenseAgg._sum.amount ?? 0;

  // Qarzdorlar endi balans bo'yicha: balans = to'lovlar - hisoblangan qarzdorliklar (manfiy = qarz)
  const debtors = debt.top;

  return NextResponse.json({
    month: currentMonth,
    summary: {
      totalIncome,
      totalExpense,
      netProfit: totalIncome - totalExpense,
      debtorsCount: debt.count,
      totalDebt: debt.total,
    },
    payments,
    expenses,
    debtors,
    students,
    teachers,
  });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }

    if (!(await can(user, 'finance', 'create'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    const body = await req.json();

    if (body.type === 'payment') {
      const studentId = String(body.studentId || '');
      const amount = parseMoney(body.amount);
      const discount = body.discount ? parseMoney(body.discount, { allowZero: true }) : 0;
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

      if (!studentId || amount === null || discount === null) {
        return NextResponse.json(
          { error: `O'quvchi va to'lov summasini to'g'ri kiriting (0 dan katta, ${MAX_MONEY.toLocaleString('ru-RU')} dan oshmasin)` },
          { status: 400 }
        );
      }

      if (!(await userInCenter(studentId, user.centerId, 'STUDENT'))) {
        return NextResponse.json(
          { error: "Tanlangan o'quvchi topilmadi" },
          { status: 400 }
        );
      }

      // Bir xil to'lov (o'quvchi, oy, summa, chegirma, usul) bugun ikkinchi marta kiritilmasin
      const today = todayRangeUtc();
      const samePayment = await prisma.payment.findFirst({
        where: {
          centerId: user.centerId,
          studentId,
          forMonth,
          amount,
          discount,
          method,
          paidAt: { gte: today.start, lt: today.end },
        },
        select: { id: true },
      });
      if (samePayment) {
        return NextResponse.json(
          {
            error:
              "Aynan shu to'lov bugun allaqachon kiritilgan. Xato bo'lsa, mavjud to'lovni tahrirlang.",
          },
          { status: 409 }
        );
      }

      const payment = await prisma.payment.create({
        data: {
          centerId: user.centerId,
          branchId: user.branchId,
          studentId,
          amount,
          discount,
          method,
          forMonth,
          notes,
        },
        include: {
          student: { select: { id: true, fullName: true, phone: true } },
        },
      });

      // SMS/Telegram: avtomatik qoida bo'yicha (qoida Telegramni qamramasa — eski Telegram xabari)
      const paymentCenterId = user.centerId;
      after(() =>
        onPaymentCreated({
          centerId: paymentCenterId,
          paymentId: payment.id,
          studentId,
          studentName: payment.student.fullName,
          amount,
          discount,
          forMonth,
          method,
        })
      );

      audit(user, {
        section: 'finance',
        action: 'CREATE',
        entityType: 'Payment',
        entityId: payment.id,
        summary: `To'lov qabul qilindi: ${payment.student.fullName}, ${amount.toLocaleString('ru-RU')} so'm (${forMonth})`,
        after: { studentId, amount, discount, method, forMonth, notes },
      });

      // Chek darhol bazaga yoziladi (yo'qolsa qayta chop etish uchun). Xato to'lovni to'xtatmaydi.
      let receipt = null;
      try {
        const r = await ensureReceipt(payment.id, user.centerId, { id: user.id, fullName: user.fullName });
        receipt = r ? await receiptForPrint(r.id, user.centerId) : null;
      } catch (error) {
        console.error('Receipt create error:', error);
      }
      return NextResponse.json({ payment, receipt }, { status: 201 });
    }

    if (body.type === 'expense') {
      const title = String(body.title || '').trim();
      const category = EXPENSE_CATEGORIES.includes(String(body.category))
        ? String(body.category)
        : 'OTHER';
      const amount = parseMoney(body.amount);
      const teacherId = body.teacherId ? String(body.teacherId) : null;

      if (!title || amount === null) {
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

      const today = todayRangeUtc();
      const sameExpense = await prisma.expense.findFirst({
        where: {
          centerId: user.centerId,
          title: { equals: title, mode: 'insensitive' },
          category,
          amount,
          teacherId: category === 'SALARY' ? teacherId : null,
          spentAt: { gte: today.start, lt: today.end },
        },
        select: { id: true },
      });
      if (sameExpense) {
        return NextResponse.json(
          {
            error:
              "Aynan shu xarajat bugun allaqachon kiritilgan. Xato bo'lsa, mavjud yozuvni tahrirlang.",
          },
          { status: 409 }
        );
      }

      const expense = await prisma.expense.create({
        data: {
          centerId: user.centerId,
          branchId: user.branchId,
          teacherId: category === 'SALARY' ? teacherId : null,
          title: title.slice(0, 200),
          category,
          amount,
          // Ish haqi qaysi oy uchun (vedomostda "To'langan" shu bo'yicha hisoblanadi)
          salaryMonth:
            category === 'SALARY'
              ? isMonthString(body.salaryMonth)
                ? body.salaryMonth
                : localMonthString(tashkentNow())
              : null,
        },
        include: {
          teacher: { select: { id: true, fullName: true } },
        },
      });

      audit(user, {
        section: expense.category === 'SALARY' ? 'salaries' : 'finance',
        action: 'CREATE',
        entityType: 'Expense',
        entityId: expense.id,
        summary: `Xarajat: ${expense.title}, ${amount.toLocaleString('ru-RU')} so'm`,
        after: {
          title: expense.title,
          category: expense.category,
          amount: expense.amount,
          teacherId: expense.teacherId,
          salaryMonth: expense.salaryMonth,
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

/** Xato kiritilgan to'lov yoki xarajatni o'chirish */
export async function DELETE(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'finance', 'archive'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const { searchParams } = new URL(req.url);
    const type = searchParams.get('type');
    const id = searchParams.get('id') || '';

    const where = { id, centerId: user.centerId };
    // Faollik tarixi uchun o'chirishdan oldingi holat
    const oldPayment =
      type === 'payment'
        ? await prisma.payment.findFirst({ where, include: { student: { select: { fullName: true } } } })
        : null;
    const oldExpense = type === 'expense' ? await prisma.expense.findFirst({ where }) : null;
    const { count } =
      type === 'payment'
        ? await prisma.payment.deleteMany({ where })
        : type === 'expense'
          ? await prisma.expense.deleteMany({ where })
          : { count: -1 };

    if (count === -1) {
      return NextResponse.json({ error: "Noto'g'ri tur" }, { status: 400 });
    }
    if (count === 0) {
      return NextResponse.json({ error: 'Yozuv topilmadi' }, { status: 404 });
    }
    if (oldPayment) {
      const { student, ...row } = oldPayment;
      audit(user, {
        section: 'finance',
        action: 'DELETE',
        entityType: 'Payment',
        entityId: id,
        summary: `To'lov o'chirildi: ${student.fullName}, ${row.amount.toLocaleString('ru-RU')} so'm`,
        before: row,
        ignore: ['id', 'centerId'],
      });
    }
    if (oldExpense) {
      audit(user, {
        section: oldExpense.category === 'SALARY' ? 'salaries' : 'finance',
        action: 'DELETE',
        entityType: 'Expense',
        entityId: id,
        summary: `Xarajat o'chirildi: ${oldExpense.title}, ${oldExpense.amount.toLocaleString('ru-RU')} so'm`,
        before: oldExpense,
        ignore: ['id', 'centerId'],
      });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Finance DELETE error:', error);
    return NextResponse.json({ error: "O'chirishda xatolik" }, { status: 500 });
  }
}

const PAYMENT_METHODS: PaymentMethod[] = ['CASH', 'CARD', 'PAYME', 'CLICK', 'TRANSFER'];

/** Xato kiritilgan to'lov yoki xarajatni tahrirlash */
export async function PATCH(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'finance', 'edit'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const body = await req.json();
    const id = String(body.id || '');

    if (body.type === 'payment') {
      const current = await prisma.payment.findFirst({
        where: { id, centerId: user.centerId },
      });
      if (!current) {
        return NextResponse.json({ error: "To'lov topilmadi" }, { status: 404 });
      }
      const studentId = body.studentId ? String(body.studentId) : current.studentId;
      const amount = body.amount !== undefined ? parseMoney(body.amount) : current.amount;
      const discount =
        body.discount !== undefined
          ? parseMoney(body.discount || 0, { allowZero: true })
          : current.discount;
      const forMonth =
        body.forMonth !== undefined
          ? isMonthString(body.forMonth)
            ? body.forMonth
            : null
          : current.forMonth;
      const method: PaymentMethod =
        body.method !== undefined && PAYMENT_METHODS.includes(body.method)
          ? body.method
          : current.method;
      const notes =
        body.notes !== undefined ? String(body.notes || '').trim().slice(0, 1000) || null : current.notes;

      if (amount === null || discount === null || !forMonth) {
        return NextResponse.json(
          { error: `Summa, chegirma va oyni to'g'ri kiriting (${MAX_MONEY.toLocaleString('ru-RU')} dan oshmasin)` },
          { status: 400 }
        );
      }
      if (current.refundedAmount > 0 && (amount < current.refundedAmount || studentId !== current.studentId)) {
        return NextResponse.json(
          {
            error:
              "Qaytarilgan to'lovning summasini qaytarilgandan kam qilib yoki boshqa o'quvchiga o'zgartirib bo'lmaydi",
          },
          { status: 400 }
        );
      }
      if (
        studentId !== current.studentId &&
        !(await userInCenter(studentId, user.centerId, 'STUDENT'))
      ) {
        return NextResponse.json({ error: "Tanlangan o'quvchi topilmadi" }, { status: 400 });
      }

      const payment = await prisma.payment.update({
        where: { id: current.id },
        data: { studentId, amount, discount, forMonth, method, notes },
        include: {
          student: { select: { id: true, fullName: true, phone: true } },
        },
      });
      audit(user, {
        section: 'finance',
        action: 'UPDATE',
        entityType: 'Payment',
        entityId: payment.id,
        summary: `To'lov o'zgartirildi: ${payment.student.fullName}`,
        before: current,
        after: { studentId, amount, discount, forMonth, method, notes },
      });
      return NextResponse.json({ payment });
    }

    if (body.type === 'expense') {
      const current = await prisma.expense.findFirst({
        where: { id, centerId: user.centerId },
      });
      if (!current) {
        return NextResponse.json({ error: 'Xarajat topilmadi' }, { status: 404 });
      }
      const title =
        body.title !== undefined ? String(body.title || '').trim().slice(0, 200) : current.title;
      const category =
        body.category !== undefined && EXPENSE_CATEGORIES.includes(String(body.category))
          ? String(body.category)
          : current.category;
      const amount = body.amount !== undefined ? parseMoney(body.amount) : current.amount;
      let teacherId =
        body.teacherId !== undefined ? (body.teacherId ? String(body.teacherId) : null) : current.teacherId;
      if (category !== 'SALARY') teacherId = null;

      if (!title || amount === null) {
        return NextResponse.json({ error: 'Xarajat nomi va summasini kiriting' }, { status: 400 });
      }
      if (
        teacherId &&
        teacherId !== current.teacherId &&
        !(await userInCenter(teacherId, user.centerId, 'TEACHER'))
      ) {
        return NextResponse.json({ error: "Tanlangan o'qituvchi topilmadi" }, { status: 400 });
      }

      const salaryMonth =
        category !== 'SALARY'
          ? null
          : isMonthString(body.salaryMonth)
            ? body.salaryMonth
            : current.salaryMonth;

      const expense = await prisma.expense.update({
        where: { id: current.id },
        data: { title, category, amount, teacherId, salaryMonth },
        include: { teacher: { select: { id: true, fullName: true } } },
      });
      audit(user, {
        section: category === 'SALARY' || current.category === 'SALARY' ? 'salaries' : 'finance',
        action: 'UPDATE',
        entityType: 'Expense',
        entityId: expense.id,
        summary: `Xarajat o'zgartirildi: ${expense.title}`,
        before: current,
        after: { title, category, amount, teacherId, salaryMonth },
      });
      return NextResponse.json({ expense });
    }

    return NextResponse.json({ error: "Noto'g'ri tur" }, { status: 400 });
  } catch (error) {
    console.error('Finance PATCH error:', error);
    return NextResponse.json({ error: 'Tahrirlashda xatolik' }, { status: 500 });
  }
}
