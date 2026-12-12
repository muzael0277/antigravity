import type { Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { hasPermission } from '@/lib/permissions';
import { localMonthString, monthRangeUtc, tashkentNow } from '@/lib/dates';

export interface ProposedQuizAction {
  type: 'CREATE_QUIZ';
  title: string;
  description?: string;
  groupId?: string;
  timeLimitMin?: number;
  questions: {
    questionText: string;
    optionA: string;
    optionB: string;
    optionC: string;
    optionD: string;
    correctOption: 'A' | 'B' | 'C' | 'D';
  }[];
}

export interface ProposedOrderAction {
  type: 'CREATE_ORDER';
  title: string;
  body: string;
}

export type ProposedAiAction = ProposedQuizAction | ProposedOrderAction;

export async function buildCenterAiContext(user: {
  id: string;
  fullName: string;
  role: Role;
  centerId: string;
  centerName: string;
}) {
  const centerId = user.centerId;
  const month = localMonthString(tashkentNow());
  const { start, end } = monthRangeUtc(month);

  const lines: string[] = [
    `Markaz: ${user.centerName}`,
    `Foydalanuvchi: ${user.fullName} (Rol: ${user.role})`,
    `Joriy oy: ${month}`,
  ];

  // Moliyaviy ma'lumotlar faqat finance:view ruxsati bor rollarga
  if (hasPermission(user.role, 'finance:view')) {
    const [inc, exp, students] = await Promise.all([
      prisma.payment.aggregate({
        where: { centerId, forMonth: month },
        _sum: { amount: true },
        _count: true,
      }),
      prisma.expense.aggregate({
        where: { centerId, spentAt: { gte: start, lt: end } },
        _sum: { amount: true },
      }),
      prisma.user.findMany({
        where: { centerId, role: 'STUDENT', isActive: true },
        select: {
          fullName: true,
          phone: true,
          enrollments: {
            where: { group: { isActive: true } },
            select: { group: { select: { course: { select: { monthlyFee: true } } } } },
          },
          studentPayments: {
            where: { forMonth: month },
            select: { amount: true, discount: true },
          },
        },
      }),
    ]);

    const debtors = students
      .map((s) => {
        const expFee = s.enrollments.reduce((sum, e) => sum + e.group.course.monthlyFee, 0);
        const paid = s.studentPayments.reduce((sum, p) => sum + p.amount + p.discount, 0);
        return { name: s.fullName, phone: s.phone, debt: Math.max(0, expFee - paid) };
      })
      .filter((d) => d.debt > 0)
      .sort((a, b) => b.debt - a.debt);

    const totalInc = inc._sum.amount ?? 0;
    const totalExp = exp._sum.amount ?? 0;
    lines.push(
      `MOLIYA (${month}): Kirim = ${totalInc.toLocaleString('ru-RU')} so'm (${inc._count} ta to'lov), Chiqim = ${totalExp.toLocaleString('ru-RU')} so'm, Sof foyda = ${(totalInc - totalExp).toLocaleString('ru-RU')} so'm.`,
      `Qarzdorlar: ${debtors.length} ta, jami qarz = ${debtors.reduce((s, d) => s + d.debt, 0).toLocaleString('ru-RU')} so'm.`,
      debtors.length > 0
        ? `Top qarzdorlar: ${debtors.slice(0, 5).map((d) => `${d.name} (${d.debt.toLocaleString('ru-RU')} so'm)`).join(', ')}`
        : 'Qarzdorlar yoq.'
    );
  }

  // Guruhlar (Ustozga faqat o'z guruhlari)
  let groupsList: { id: string; name: string; courseName: string }[] = [];
  if (hasPermission(user.role, 'groups:view')) {
    const groups = await prisma.group.findMany({
      where: user.role === 'TEACHER' ? { centerId, teacherId: user.id } : { centerId },
      select: {
        id: true,
        name: true,
        daysOfWeek: true,
        startTime: true,
        endTime: true,
        course: { select: { name: true } },
        _count: { select: { students: true } },
      },
    });
    groupsList = groups.map((g) => ({
      id: g.id,
      name: g.name,
      courseName: g.course.name,
    }));
    lines.push(
      `GURUHLAR (${groups.length} ta): ${groups
        .slice(0, 12)
        .map((g) => `${g.name} [${g.course.name}, ${g._count.students} o'quvchi, ${g.daysOfWeek} ${g.startTime}-${g.endTime}, id=${g.id}]`)
        .join('; ')}`
    );
  }

  // Lidlar (Marketer / Reception / Admin / Manager)
  if (hasPermission(user.role, 'leads:view')) {
    const leads = await prisma.lead.findMany({
      where: { centerId },
      select: { status: true, source: true },
    });
    const newC = leads.filter((l) => l.status === 'NEW').length;
    const trialC = leads.filter((l) => l.status === 'TRIAL').length;
    const enrC = leads.filter((l) => l.status === 'ENROLLED').length;
    lines.push(
      `LIDLAR: Jami=${leads.length}, Yangi=${newC}, Sinov=${trialC}, O'quvchi bo'lgan=${enrC}.`
    );
  }

  return {
    contextText: lines.join('\n'),
    groups: groupsList,
    canCreateQuiz: hasPermission(user.role, 'assignments:manage'),
    canCreateOrder: hasPermission(user.role, 'orders:manage'),
  };
}
