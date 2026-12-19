import { NextRequest, NextResponse, after } from 'next/server';
import { onPaymentCreated } from '@/lib/messages';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { isMonthString, localMonthString, monthRangeUtc, tashkentNow, todayRangeUtc } from '@/lib/dates';
import { userInCenter } from '@/lib/tenant';
import { MAX_MONEY, cleanText, parseMoney } from '@/lib/validate';
import { debtSummary } from '@/lib/billing-service';
import { ensureReceipt, receiptForPrint } from '@/lib/receipts';
import { methodsNotice } from '@/lib/payment-methods';
import { discountReasonFor, normalizeIdempotencyKey, normalizeLines } from '@/lib/payment-rules';
import { PaymentError, createPayment, voidPayment } from '@/lib/payment-service';

const EXPENSE_CATEGORIES = ['SALARY', 'RENT', 'MARKETING', 'OTHER'];

function paymentErrorResponse(error: unknown) {
  if (error instanceof PaymentError) {
    return NextResponse.json({ error: error.message, ...error.extra }, { status: error.status });
  }
  return null;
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

  const [payments, expenses, incomeAgg, expenseAgg, teachers, debt] = await Promise.all([
    // Bekor qilingan to'lovlar ham ro'yxatda ko'rinadi (belgi bilan), lekin kirimga kirmaydi
    prisma.payment.findMany({
      where: { centerId: user.centerId, forMonth: currentMonth },
      orderBy: [{ paidAt: 'desc' }, { batchSeq: 'asc' }],
      take: 100,
      include: {
        student: { select: { id: true, fullName: true, phone: true } },
        group: { select: { id: true, name: true } },
        refunds: {
          orderBy: { createdAt: 'asc' },
          include: { receipts: { select: { id: true, number: true }, take: 1 } },
        },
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
      where: { centerId: user.centerId, forMonth: currentMonth, voidedAt: null },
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
    teachers,
  });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }

    const body = await req.json();
    const centerId = user.centerId;

    // To'lovni bekor qilish — "arxivlash" huquqi, qolgan amallar — "qo'shish" huquqi
    const needed = body.type === 'voidPayment' ? 'archive' : 'create';
    if (!(await can(user, 'finance', needed))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }

    if (body.type === 'payment') {
      const studentId = String(body.studentId || '');
      const forMonth = isMonthString(body.forMonth)
        ? body.forMonth
        : localMonthString(tashkentNow());
      const discount = body.discount ? parseMoney(body.discount, { allowZero: true }) : 0;

      if (!studentId) {
        return NextResponse.json({ error: "O'quvchini tanlang" }, { status: 400 });
      }
      if (discount === null) {
        return NextResponse.json(
          { error: `Chegirma summasini to'g'ri kiriting (${MAX_MONEY.toLocaleString('ru-RU')} dan oshmasin)` },
          { status: 400 }
        );
      }
      const parsed = normalizeLines(body);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      const reason = discountReasonFor(discount, body.discountReason);
      if (!reason.ok) return NextResponse.json({ error: reason.error }, { status: 400 });
      const notes = cleanText(body.notes, 1000);

      let result;
      try {
        result = await createPayment({
          centerId,
          branchId: user.branchId,
          userId: user.id,
          studentId,
          forMonth,
          lines: parsed.lines,
          discount,
          discountReason: reason.reason,
          notes,
          idempotencyKey: normalizeIdempotencyKey(body.idempotencyKey),
          confirmDuplicate: body.confirmDuplicate === true,
        });
      } catch (error) {
        const res = paymentErrorResponse(error);
        if (res) return res;
        throw error;
      }

      const head = result.payments[0];
      if (!result.replay) {
        const total = parsed.total;
        const studentName = head.student.fullName;
        // SMS/Telegram: avtomatik qoida bo'yicha (qoida Telegramni qamramasa — eski Telegram xabari).
        // Bo'lingan to'lovda ham bitta xabar: jami summa va usullar.
        after(() =>
          onPaymentCreated({
            centerId,
            paymentId: head.id,
            studentId,
            studentName,
            amount: total,
            discount,
            forMonth,
            methodText: methodsNotice(parsed.lines),
          })
        );

        audit(user, {
          section: 'finance',
          action: 'CREATE',
          entityType: 'Payment',
          entityId: head.id,
          summary:
            `To'lov qabul qilindi: ${studentName}, ${total.toLocaleString('ru-RU')} so'm (${forMonth})` +
            (parsed.lines.length > 1 ? `, ${parsed.lines.length} qatorga bo'lingan` : ''),
          after: {
            studentId,
            forMonth,
            discount,
            discountReason: reason.reason,
            notes,
            lines: parsed.lines,
          },
        });
      }

      // Chek darhol bazaga yoziladi (yo'qolsa qayta chop etish uchun). Xato to'lovni to'xtatmaydi.
      let receipt = null;
      try {
        const r = await ensureReceipt(head.id, centerId, { id: user.id, fullName: user.fullName });
        receipt = r ? await receiptForPrint(r.id, centerId) : null;
      } catch (error) {
        console.error('Receipt create error:', error);
      }
      return NextResponse.json(
        { payment: head, payments: result.payments, receipt, replay: result.replay },
        { status: result.replay ? 200 : 201 }
      );
    }

    if (body.type === 'voidPayment') {
      try {
        const done = await voidPayment({
          centerId,
          paymentId: String(body.id || ''),
          reason: body.reason,
          userId: user.id,
        });
        const total = done.rows.reduce((s, r) => s + r.amount, 0);
        audit(user, {
          section: 'finance',
          action: 'CANCEL',
          entityType: 'Payment',
          entityId: done.rows[0].id,
          summary: `To'lov bekor qilindi: ${done.rows[0].student.fullName}, ${total.toLocaleString('ru-RU')} so'm — ${done.reason}`,
          before: { voidedAt: null },
          after: { voidedAt: done.voidedAt.toISOString(), voidReason: done.reason, rows: done.rows.length },
        });
        return NextResponse.json({ ok: true, voidedAt: done.voidedAt, count: done.rows.length });
      } catch (error) {
        const res = paymentErrorResponse(error);
        if (res) return res;
        throw error;
      }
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
        !(await userInCenter(teacherId, centerId, 'TEACHER'))
      ) {
        return NextResponse.json(
          { error: "Tanlangan o'qituvchi topilmadi" },
          { status: 400 }
        );
      }

      const today = todayRangeUtc();
      const sameExpense = await prisma.expense.findFirst({
        where: {
          centerId,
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
          centerId,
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

/**
 * Xarajatni o'chirish. To'lovlar o'chirilmaydi: moliyaviy tarix saqlanadi, xato kiritilgan to'lov
 * sabab ko'rsatib bekor qilinadi (POST type: "voidPayment").
 */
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

    if (type === 'payment') {
      return NextResponse.json(
        {
          error:
            "To'lovlar o'chirilmaydi: moliyaviy tarix saqlanadi. Xato kiritilgan to'lovni sabab ko'rsatib bekor qiling.",
        },
        { status: 400 }
      );
    }
    if (type !== 'expense') {
      return NextResponse.json({ error: "Noto'g'ri tur" }, { status: 400 });
    }

    const where = { id, centerId: user.centerId };
    // Faollik tarixi uchun o'chirishdan oldingi holat
    const oldExpense = await prisma.expense.findFirst({ where });
    const { count } = await prisma.expense.deleteMany({ where });
    if (count === 0) {
      return NextResponse.json({ error: 'Yozuv topilmadi' }, { status: 404 });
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

/**
 * To'lovda faqat izoh tahrirlanadi: summa, chegirma, usul, oy va o'quvchi o'zgarmaydi
 * (o'zgartirish moliyaviy tarixni jimgina buzadi). Xato bo'lsa — to'lovni bekor qilib, qayta kiritiladi.
 * Xarajatni esa to'liq tahrirlash mumkin.
 */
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
      if (current.voidedAt) {
        return NextResponse.json({ error: "Bekor qilingan to'lov tahrirlanmaydi" }, { status: 409 });
      }

      // Pul bilan bog'liq maydonlar o'zgarmasligi kerak (bir xil qiymat yuborilsa — e'tiborsiz)
      const changed: string[] = [];
      if (body.studentId !== undefined && String(body.studentId) !== current.studentId) changed.push("o'quvchi");
      if (body.amount !== undefined && parseMoney(body.amount) !== current.amount) changed.push('summa');
      if (
        body.discount !== undefined &&
        parseMoney(body.discount || 0, { allowZero: true }) !== current.discount
      ) {
        changed.push('chegirma');
      }
      if (body.forMonth !== undefined && body.forMonth !== current.forMonth) changed.push('oy');
      if (body.method !== undefined && body.method !== current.method) changed.push('usul');
      if (changed.length > 0) {
        return NextResponse.json(
          {
            error:
              `To'lovning ${changed.join(', ')} o'zgartirilmaydi: moliyaviy yozuv saqlanadi. ` +
              "Xato bo'lsa, to'lovni sabab ko'rsatib bekor qiling va qayta kiriting.",
          },
          { status: 400 }
        );
      }

      const notes = body.notes !== undefined ? cleanText(body.notes, 1000) : current.notes;
      const payment = await prisma.payment.update({
        where: { id: current.id },
        data: { notes },
        include: {
          student: { select: { id: true, fullName: true, phone: true } },
        },
      });
      audit(user, {
        section: 'finance',
        action: 'UPDATE',
        entityType: 'Payment',
        entityId: payment.id,
        summary: `To'lov izohi o'zgartirildi: ${payment.student.fullName}`,
        before: { notes: current.notes },
        after: { notes },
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
