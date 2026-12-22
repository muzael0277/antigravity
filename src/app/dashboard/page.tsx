import { getCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { uz } from '@/i18n/uz';
import {
  lastNMonths,
  localDateString,
  localMonthString,
  monthRangeUtc,
  tashkentNow,
} from '@/lib/dates';
import FinanceDashboard from '@/components/dashboards/FinanceDashboard';
import TeacherDashboard from '@/components/dashboards/TeacherDashboard';
import MarketerDashboard from '@/components/dashboards/MarketerDashboard';
import ReceptionDashboard from '@/components/dashboards/ReceptionDashboard';
import StudentParentDashboard from '@/components/dashboards/StudentParentDashboard';
import { debtSummary, getBalance } from '@/lib/billing-service';
import { methodDisplay } from '@/lib/payment-methods';

const MONTH_SHORT: Record<string, string> = {
  '01': 'Yan',
  '02': 'Fev',
  '03': 'Mar',
  '04': 'Apr',
  '05': 'May',
  '06': 'Iyun',
  '07': 'Iyul',
  '08': 'Avg',
  '09': 'Sen',
  '10': 'Okt',
  '11': 'Noy',
  '12': 'Dek',
};

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return null;

  const centerId = user.centerId;
  const centerName = user.center?.name || 'EXXO CRM';
  const branchName = user.branch?.name || 'Asosiy filial';
  const now = tashkentNow();
  const currentMonth = localMonthString(now);
  const today = localDateString(now);

  // 1. ADMIN / MANAGER / ACCOUNTANT -> Moliyaviy holat asosiy o'rinda
  if (
    user.role === 'ADMIN' ||
    user.role === 'MANAGER' ||
    user.role === 'ACCOUNTANT'
  ) {
    const months = lastNMonths(6, now);
    const { start, end } = monthRangeUtc(currentMonth);

    const [
      incomeAgg,
      expenseAgg,
      debt,
      recentPayments,
      studentsCount,
      teachersCount,
      groupsCount,
      newLeadsCount,
      monthlyResults,
    ] = await Promise.all([
      prisma.payment.aggregate({
        where: { centerId, forMonth: currentMonth, voidedAt: null },
        _sum: { amount: true, refundedAmount: true },
      }),
      prisma.expense.aggregate({
        where: { centerId, spentAt: { gte: start, lt: end } },
        _sum: { amount: true },
      }),
      debtSummary(centerId, 5),
      prisma.payment.findMany({
        where: { centerId, voidedAt: null },
        orderBy: { paidAt: 'desc' },
        take: 5,
        include: { student: { select: { fullName: true } } },
      }),
      prisma.user.count({ where: { centerId, role: 'STUDENT', isActive: true } }),
      prisma.user.count({ where: { centerId, role: 'TEACHER', isActive: true } }),
      prisma.group.count({ where: { centerId, isActive: true } }),
      prisma.lead.count({ where: { centerId, status: 'NEW' } }),
      Promise.all(
        months.map(async (m) => {
          const r = monthRangeUtc(m);
          const [inc, exp] = await Promise.all([
            prisma.payment.aggregate({
              where: { centerId, forMonth: m, voidedAt: null },
              _sum: { amount: true, refundedAmount: true },
            }),
            prisma.expense.aggregate({
              where: { centerId, spentAt: { gte: r.start, lt: r.end } },
              _sum: { amount: true },
            }),
          ]);
          return {
            month: m,
            label: MONTH_SHORT[m.slice(5, 7)] || m,
            // Qaytarilgan summa kirimdan ayriladi (yuqoridagi totalIncome bilan bir xil qoida)
            income: (inc._sum.amount ?? 0) - (inc._sum.refundedAmount ?? 0),
            expense: exp._sum.amount ?? 0,
          };
        })
      ),
    ]);

    const totalIncome = (incomeAgg._sum.amount ?? 0) - (incomeAgg._sum.refundedAmount ?? 0);
    const totalExpense = expenseAgg._sum.amount ?? 0;

    return (
      <FinanceDashboard
        centerName={centerName}
        branchName={branchName}
        userName={user.fullName}
        roleLabel={uz.roles[user.role]}
        month={currentMonth}
        totalIncome={totalIncome}
        totalExpense={totalExpense}
        netProfit={totalIncome - totalExpense}
        debtorsCount={debt.count}
        totalDebt={debt.total}
        monthlySeries={monthlyResults}
        topDebtors={debt.top.map((d) => ({ id: d.id, fullName: d.fullName, phone: d.phone, debt: d.debt }))}
        recentPayments={recentPayments.map((p) => ({
          id: p.id,
          amount: p.amount,
          methodLabel: methodDisplay(p.method, p.methodLabel),
          paidAt: localDateString(p.paidAt),
          studentName: p.student.fullName,
        }))}
        counts={{
          students: studentsCount,
          teachers: teachersCount,
          groups: groupsCount,
          newLeads: newLeadsCount,
        }}
      />
    );
  }

  // 2. TEACHER -> Darslar, guruhlar va bugungi davomat
  if (user.role === 'TEACHER') {
    const [groups, scoreAgg] = await Promise.all([
      prisma.group.findMany({
        where: { centerId, teacherId: user.id },
        orderBy: { name: 'asc' },
        include: {
          course: { select: { name: true } },
          room: { select: { name: true } },
          _count: { select: { students: true } },
          lessonSessions: {
            where: { lessonDate: today },
            select: { id: true },
          },
        },
      }),
      prisma.attendance.aggregate({
        where: {
          centerId,
          lesson: { group: { teacherId: user.id } },
          score: { not: null },
        },
        _avg: { score: true },
      }),
    ]);

    return (
      <TeacherDashboard
        centerName={centerName}
        userName={user.fullName}
        today={today}
        groupsCount={groups.length}
        studentsCount={groups.reduce((s, g) => s + g._count.students, 0)}
        markedTodayCount={groups.filter((g) => g.lessonSessions.length > 0).length}
        avgScore={scoreAgg._avg.score}
        groups={groups.map((g) => ({
          id: g.id,
          name: g.name,
          courseName: g.course.name,
          daysOfWeek: g.daysOfWeek,
          startTime: g.startTime,
          endTime: g.endTime,
          roomName: g.room?.name ?? null,
          studentsCount: g._count.students,
          markedToday: g.lessonSessions.length > 0,
        }))}
      />
    );
  }

  // 3. MARKETER -> Lidlar oqimi va konversiya
  if (user.role === 'MARKETER') {
    const leads = await prisma.lead.findMany({
      where: { centerId },
      orderBy: { createdAt: 'desc' },
    });
    const sources = ['INSTAGRAM', 'TELEGRAM', 'PHONE', 'REFERRAL', 'OTHER'] as const;

    return (
      <MarketerDashboard
        centerName={centerName}
        userName={user.fullName}
        totalLeads={leads.length}
        newLeads={leads.filter((l) => l.status === 'NEW').length}
        trialLeads={leads.filter((l) => l.status === 'TRIAL').length}
        enrolledLeads={leads.filter((l) => l.status === 'ENROLLED').length}
        bySource={sources.map((src) => ({
          source: src,
          count: leads.filter((l) => l.source === src).length,
        }))}
        recentLeads={leads.slice(0, 6).map((l) => ({
          id: l.id,
          fullName: l.fullName,
          phone: l.phone,
          courseName: l.courseName,
          source: l.source,
          status: l.status,
        }))}
      />
    );
  }

  // 4. RECEPTION -> Qabulxona va tezkor amallar
  if (user.role === 'RECEPTION') {
    const [studentsCount, debt, groups, newLeads] = await Promise.all([
      prisma.user.count({ where: { centerId, role: 'STUDENT', isActive: true } }),
      debtSummary(centerId, 0),
      prisma.group.findMany({
        where: { centerId },
        orderBy: { startTime: 'asc' },
        take: 6,
        include: {
          course: { select: { name: true } },
          teacher: { select: { fullName: true } },
          room: { select: { name: true } },
        },
      }),
      prisma.lead.findMany({
        where: { centerId, status: 'NEW' },
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
    ]);

    return (
      <ReceptionDashboard
        centerName={centerName}
        userName={user.fullName}
        studentsCount={studentsCount}
        groupsCount={groups.length}
        newLeadsCount={newLeads.length}
        debtorsCount={debt.count}
        totalDebt={debt.total}
        todayGroups={groups.map((g) => ({
          id: g.id,
          name: g.name,
          courseName: g.course.name,
          teacherName: g.teacher.fullName,
          startTime: g.startTime,
          endTime: g.endTime,
          roomName: g.room?.name ?? null,
        }))}
        newLeads={newLeads.map((l) => ({
          id: l.id,
          fullName: l.fullName,
          phone: l.phone,
          courseName: l.courseName,
        }))}
      />
    );
  }

  // 5. STUDENT / PARENT -> Shaxsiy o'zlashtirish va davomat
  const isParent = user.role === 'PARENT';
  let targetStudentId: string | null = isParent ? null : user.id;
  let studentName: string | null = isParent ? null : user.fullName;
  let childrenNames: string[] = [];

  if (isParent) {
    const links = await prisma.parentStudent.findMany({
      where: { centerId, parentId: user.id },
      include: { student: { select: { id: true, fullName: true } } },
    });
    childrenNames = links.map((l) => l.student.fullName);
    if (links[0]) {
      targetStudentId = links[0].student.id;
      studentName = links[0].student.fullName;
    }
  }

  if (!targetStudentId) {
    return (
      <StudentParentDashboard
        isParent={isParent}
        centerName={centerName}
        userName={user.fullName}
        studentName={null}
        childrenNames={[]}
        groupsCount={0}
        attendanceRate={0}
        avgScore={null}
        balance={0}
        recentLessons={[]}
      />
    );
  }

  const [enrollments, attendances, balance] = await Promise.all([
    prisma.groupStudent.findMany({
      where: { centerId, studentId: targetStudentId },
      select: { id: true },
    }),
    prisma.attendance.findMany({
      where: { centerId, studentId: targetStudentId },
      orderBy: { lesson: { lessonDate: 'desc' } },
      take: 30,
      include: {
        lesson: {
          include: { group: { select: { name: true } } },
        },
      },
    }),
    getBalance(centerId, targetStudentId),
  ]);

  const presentOrLate = attendances.filter(
    (a) => a.status === 'PRESENT' || a.status === 'LATE'
  ).length;
  const attendanceRate =
    attendances.length > 0 ? Math.round((presentOrLate / attendances.length) * 100) : 0;
  const scored = attendances.filter((a) => a.score !== null);
  const avgScore =
    scored.length > 0
      ? scored.reduce((s, a) => s + (a.score || 0), 0) / scored.length
      : null;
  return (
    <StudentParentDashboard
      isParent={isParent}
      centerName={centerName}
      userName={user.fullName}
      studentName={studentName}
      childrenNames={childrenNames}
      groupsCount={enrollments.length}
      attendanceRate={attendanceRate}
      avgScore={avgScore}
      balance={balance.balance}
      recentLessons={attendances.slice(0, 5).map((a) => ({
        id: a.id,
        lessonDate: a.lesson.lessonDate,
        groupName: a.lesson.group.name,
        topic: a.lesson.topic,
        status: a.status,
        score: a.score,
        homeworkGrade: a.homeworkGrade,
      }))}
    />
  );
}
