import { getBalance } from '@/lib/billing-service';
import { methodDisplay, purposeDisplay } from '@/lib/payment-methods';
import type { Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { localMonthString, monthRangeUtc, tashkentNow } from '@/lib/dates';
import { toolNamesFor } from '@/lib/social-policy';
import type { Matrix } from '@/lib/access-core';
import type { ToolSpec } from '@/lib/llm/types';

/**
 * AI agent funksiyalari. Har bir funksiya:
 *  - shaxsni (identity) bazadan oladi, model yuborgan ID'ga ishonmaydi;
 *  - so'rovni shu shaxs / rol doirasiga cheklaydi (centerId + egalik tekshiruvi);
 *  - natijani kichik va faqat kerakli maydonlar bilan qaytaradi (telefon, parol, tokenlar yo'q).
 */

export interface Identity {
  centerId: string;
  /** `access`: markazning rollar matritsasi (bo'lmasa standart huquqlar) */
  user: { id: string; role: Role; fullName: string; access?: Matrix | null } | null;
}

type Json = Record<string, unknown>;

const LIMIT = 20;
const clip = (s: string | null | undefined, n = 200) => (s ? s.slice(0, n) : null);

const STATUS_UZ: Record<string, string> = { PRESENT: 'keldi', ABSENT: 'kelmadi', LATE: 'kechikdi' };
const GRADE_UZ: Record<string, string> = { EXCELLENT: "a'lo", GOOD: 'yaxshi', UNSATISFACTORY: 'qoniqarsiz' };

/** Funksiyalar ro'yxati (modelga beriladi) */
export function toolDeclarations(identity: Identity) {
  const names = new Set(toolNamesFor(identity.user?.role ?? null, identity.user?.access));
  const all: { name: string; description: string; properties?: Json; required?: string[] }[] = [
    { name: 'get_my_schedule', description: "Mening guruhlarim va dars jadvalim" },
    { name: 'get_my_attendance', description: "Mening so'nggi darslardagi davomatim va baholarim" },
    { name: 'get_my_assignments', description: "Mening uy vazifalarim, test natijalarim va ballarim" },
    { name: 'get_my_payments', description: "Mening to'lovlarim va kurs narxlarim" },
    { name: 'get_my_children', description: 'Mening bog\'langan farzandlarim ro\'yxati' },
    {
      name: 'get_child_info',
      description: "Farzandim haqida: davomat, vazifalar, to'lovlar yoki jadval",
      properties: {
        child_name: { type: 'string', description: 'Farzandning ismi (bog\'langan farzandlar ichidan)' },
        what: { type: 'string', enum: ['attendance', 'assignments', 'payments', 'schedule'] },
      },
      required: ['child_name', 'what'],
    },
    { name: 'get_my_groups', description: 'Men dars beradigan guruhlar' },
    {
      name: 'get_group_students',
      description: "Mening guruhimdagi o'quvchilar ro'yxati (faqat o'z guruhim)",
      properties: { group_name: { type: 'string' } },
      required: ['group_name'],
    },
    {
      name: 'get_group_attendance',
      description: "Mening guruhimning so'nggi darslardagi davomati (faqat o'z guruhim)",
      properties: { group_name: { type: 'string' } },
      required: ['group_name'],
    },
    { name: 'get_my_salary_kpi', description: "Mening maoshim va KPI natijalarim" },
    { name: 'get_all_groups', description: 'Markazdagi barcha guruhlar' },
    { name: 'get_finance_summary', description: "Joriy oy moliyaviy xulosasi: tushum, xarajat" },
    { name: 'get_recent_payments', description: "So'nggi to'lovlar ro'yxati" },
    { name: 'get_leads_summary', description: "Lidlar (so'rovlar) xulosasi va so'nggilari" },
    { name: 'get_staff_list', description: 'Markaz xodimlari (ism, rol, filial)' },
    {
      name: 'search_students',
      description: "O'quvchini ism bo'yicha qidirish",
      properties: { name: { type: 'string' } },
      required: ['name'],
    },
  ];
  return all.filter((t) => names.has(t.name));
}

/** Provayderga neytral (JSON Schema) formatda e'lonlar. Gemini/OpenAI formatiga router o'zi aylantiradi. */
export function toolSpecs(identity: Identity): ToolSpec[] {
  return toolDeclarations(identity).map((t) => ({
    name: t.name,
    description: t.description,
    ...(t.properties
      ? { parameters: { type: 'object', properties: t.properties, required: t.required ?? [] } }
      : {}),
  }));
}

/** Funksiyani ishga tushirish: avval ruxsat, keyin ma'lumot */
export async function runTool(name: string, args: Record<string, unknown>, identity: Identity): Promise<Json> {
  const allowed = toolNamesFor(identity.user?.role ?? null, identity.user?.access);
  if (!allowed.includes(name)) return { error: "Bu ma'lumot sizning hisobingiz uchun mavjud emas." };
  const str = (v: unknown) => String(v ?? '').trim().slice(0, 80);
  try {
    switch (name) {
      case 'get_my_schedule':
        return studentSchedule(identity.centerId, identity.user!.id);
      case 'get_my_attendance':
        return studentAttendance(identity.centerId, identity.user!.id);
      case 'get_my_assignments':
        return studentAssignments(identity.centerId, identity.user!.id);
      case 'get_my_payments':
        return studentPayments(identity.centerId, identity.user!.id);
      case 'get_my_children':
        return myChildren(identity.centerId, identity.user!.id);
      case 'get_child_info': {
        const child = await linkedChild(identity.centerId, identity.user!.id, str(args.child_name));
        if ('error' in child) return child;
        const what = str(args.what);
        if (what === 'attendance') return studentAttendance(identity.centerId, child.id);
        if (what === 'assignments') return studentAssignments(identity.centerId, child.id);
        if (what === 'payments') return studentPayments(identity.centerId, child.id);
        if (what === 'schedule') return studentSchedule(identity.centerId, child.id);
        return { error: "Noto'g'ri so'rov turi" };
      }
      case 'get_my_groups':
        return teacherGroups(identity.centerId, identity.user!.id);
      case 'get_group_students':
        return teacherGroupStudents(identity.centerId, identity.user!.id, str(args.group_name));
      case 'get_group_attendance':
        return teacherGroupAttendance(identity.centerId, identity.user!.id, str(args.group_name));
      case 'get_my_salary_kpi':
        return teacherSalaryKpi(identity.centerId, identity.user!.id);
      case 'get_all_groups':
        return allGroups(identity.centerId);
      case 'get_finance_summary':
        return financeSummary(identity.centerId);
      case 'get_recent_payments':
        return recentPayments(identity.centerId);
      case 'get_leads_summary':
        return leadsSummary(identity.centerId);
      case 'get_staff_list':
        return staffList(identity.centerId);
      case 'search_students':
        return searchStudents(identity.centerId, str(args.name));
      default:
        return { error: 'Noma\'lum funksiya' };
    }
  } catch {
    return { error: "Ma'lumotni olishda xatolik" };
  }
}

// ---------- O'quvchi (va farzand) ----------

async function studentSchedule(centerId: string, studentId: string) {
  const rows = await prisma.groupStudent.findMany({
    where: { centerId, studentId },
    take: LIMIT,
    select: {
      group: {
        select: {
          name: true,
          daysOfWeek: true,
          startTime: true,
          endTime: true,
          course: { select: { name: true } },
          teacher: { select: { fullName: true } },
        },
      },
    },
  });
  return {
    groups: rows.map((r) => ({
      guruh: r.group.name,
      kurs: r.group.course.name,
      kunlar: r.group.daysOfWeek,
      vaqt: `${r.group.startTime}-${r.group.endTime}`,
      ustoz: r.group.teacher.fullName,
    })),
  };
}

async function studentAttendance(centerId: string, studentId: string) {
  const rows = await prisma.attendance.findMany({
    where: { centerId, studentId },
    orderBy: { lesson: { lessonDate: 'desc' } },
    take: LIMIT,
    select: {
      status: true,
      score: true,
      homeworkGrade: true,
      lesson: { select: { lessonDate: true, topic: true, group: { select: { name: true } } } },
    },
  });
  const present = rows.filter((r) => r.status === 'PRESENT').length;
  const late = rows.filter((r) => r.status === 'LATE').length;
  return {
    oxirgi_darslar: rows.map((r) => ({
      sana: r.lesson.lessonDate,
      guruh: r.lesson.group.name,
      mavzu: clip(r.lesson.topic, 120),
      holat: STATUS_UZ[r.status] ?? r.status,
      ball: r.score,
      uy_vazifasi: r.homeworkGrade ? GRADE_UZ[r.homeworkGrade] ?? r.homeworkGrade : null,
    })),
    xulosa: { jami: rows.length, kelgan: present, kechikkan: late, kelmagan: rows.length - present - late },
  };
}

async function studentAssignments(centerId: string, studentId: string) {
  const enrolled = await prisma.groupStudent.findMany({
    where: { centerId, studentId },
    select: { groupId: true },
  });
  const groupIds = enrolled.map((e) => e.groupId);
  const assignments = await prisma.assignment.findMany({
    where: { centerId, groupId: { in: groupIds } },
    orderBy: { createdAt: 'desc' },
    take: LIMIT,
    select: {
      title: true,
      type: true,
      dueDate: true,
      showScore: true,
      group: { select: { name: true } },
      submissions: {
        where: { studentId },
        select: { score: true, homeworkGrade: true, teacherComment: true, quizCorrectCount: true, quizTotalCount: true },
        take: 1,
      },
    },
  });
  return {
    vazifalar: assignments.map((a) => {
      const sub = a.submissions[0];
      // Ustoz test natijasini yashirgan bo'lsa, ball ko'rsatilmaydi
      const hide = a.type === 'QUIZ' && !a.showScore;
      return {
        nomi: a.title,
        turi: a.type === 'QUIZ' ? 'test' : 'uy vazifasi',
        guruh: a.group.name,
        muddat: a.dueDate,
        topshirildi: !!sub,
        ball: hide ? null : (sub?.score ?? null),
        baho: !hide && sub?.homeworkGrade ? GRADE_UZ[sub.homeworkGrade] ?? sub.homeworkGrade : null,
        test_natija: !hide && sub?.quizTotalCount ? `${sub.quizCorrectCount ?? 0}/${sub.quizTotalCount}` : null,
        ustoz_izohi: clip(sub?.teacherComment, 200),
      };
    }),
  };
}

async function studentPayments(centerId: string, studentId: string) {
  const [payments, enrolled, bal] = await Promise.all([
    prisma.payment.findMany({
      where: { centerId, studentId, voidedAt: null },
      orderBy: { paidAt: 'desc' },
      take: 12,
      select: {
        amount: true,
        discount: true,
        forMonth: true,
        method: true,
        methodLabel: true,
        purpose: true,
        paidAt: true,
      },
    }),
    prisma.groupStudent.findMany({
      where: { centerId, studentId },
      take: 10,
      select: { group: { select: { course: { select: { name: true, monthlyFee: true } } } } },
    }),
    getBalance(centerId, studentId),
  ]);
  return {
    // Balans = to'lovlar - hisoblangan qarzdorliklar; manfiy bo'lsa qarz bor
    balans: bal.balance,
    qarz: bal.balance < 0 ? -bal.balance : 0,
    kurslar: enrolled.map((e) => ({
      kurs: e.group.course.name,
      oylik_narx: e.group.course.monthlyFee,
    })),
    tolovlar: payments.map((p) => ({
      oy: p.forMonth,
      summa: p.amount,
      chegirma: p.discount,
      usul: methodDisplay(p.method, p.methodLabel),
      // Faqat o'qish haqini yopuvchi to'lovlar balansni oshiradi (ro'yxatdan o'tish, kitob va h.k. emas)
      maqsad: purposeDisplay(p.purpose),
      sana: p.paidAt.toISOString().slice(0, 10),
    })),
  };
}

/** Ota-onaning bog'langan farzandlari (faqat ism va ID, boshqa ma'lumot yo'q) */
async function linkedChildren(centerId: string, parentId: string) {
  const links = await prisma.parentStudent.findMany({
    where: { centerId, parentId },
    select: { student: { select: { id: true, fullName: true } } },
  });
  return links.map((l) => l.student);
}

async function myChildren(centerId: string, parentId: string) {
  const kids = await linkedChildren(centerId, parentId);
  return { farzandlar: kids.map((k) => k.fullName) };
}

/** Ism bo'yicha faqat bog'langan farzandni topadi; boshqa birovnikini topmaydi */
async function linkedChild(centerId: string, parentId: string, name: string) {
  const kids = await linkedChildren(centerId, parentId);
  const q = name.toLowerCase();
  const found = kids.filter((k) => q && k.fullName.toLowerCase().includes(q));
  if (found.length === 0) return { error: "Bunday farzand sizning hisobingizga bog'lanmagan" };
  if (found.length > 1) return { error: "Bir nechta farzand mos keladi, to'liqroq ism yozing" };
  return found[0];
}

// ---------- O'qituvchi ----------

async function teacherGroups(centerId: string, teacherId: string) {
  const groups = await prisma.group.findMany({
    where: { centerId, teacherId },
    take: LIMIT,
    select: {
      name: true,
      daysOfWeek: true,
      startTime: true,
      endTime: true,
      course: { select: { name: true } },
      _count: { select: { students: true } },
    },
  });
  return {
    guruhlar: groups.map((g) => ({
      guruh: g.name,
      kurs: g.course.name,
      kunlar: g.daysOfWeek,
      vaqt: `${g.startTime}-${g.endTime}`,
      oquvchilar_soni: g._count.students,
    })),
  };
}

/** Faqat o'qituvchining o'z guruhi (boshqasini topmaydi) */
async function ownGroup(centerId: string, teacherId: string, name: string) {
  const q = name.toLowerCase();
  if (!q) return null;
  const groups = await prisma.group.findMany({
    where: { centerId, teacherId },
    select: { id: true, name: true },
  });
  const found = groups.filter((g) => g.name.toLowerCase().includes(q));
  return found.length === 1 ? found[0] : null;
}

async function teacherGroupStudents(centerId: string, teacherId: string, groupName: string) {
  const group = await ownGroup(centerId, teacherId, groupName);
  if (!group) return { error: "Bunday guruh sizda topilmadi (yoki nomi noaniq)" };
  const members = await prisma.groupStudent.findMany({
    where: { centerId, groupId: group.id },
    take: 60,
    select: { student: { select: { fullName: true } } },
  });
  return { guruh: group.name, oquvchilar: members.map((m) => m.student.fullName) };
}

async function teacherGroupAttendance(centerId: string, teacherId: string, groupName: string) {
  const group = await ownGroup(centerId, teacherId, groupName);
  if (!group) return { error: "Bunday guruh sizda topilmadi (yoki nomi noaniq)" };
  const lessons = await prisma.lessonSession.findMany({
    where: { centerId, groupId: group.id },
    orderBy: { lessonDate: 'desc' },
    take: 10,
    select: {
      lessonDate: true,
      topic: true,
      attendances: { select: { status: true, student: { select: { fullName: true } } } },
    },
  });
  return {
    guruh: group.name,
    darslar: lessons.map((l) => ({
      sana: l.lessonDate,
      mavzu: clip(l.topic, 120),
      kelgan: l.attendances.filter((a) => a.status === 'PRESENT').length,
      kechikkan: l.attendances.filter((a) => a.status === 'LATE').length,
      kelmagan: l.attendances.filter((a) => a.status === 'ABSENT').map((a) => a.student.fullName),
    })),
  };
}

async function teacherSalaryKpi(centerId: string, teacherId: string) {
  const [salaries, kpis] = await Promise.all([
    prisma.expense.findMany({
      where: { centerId, teacherId },
      orderBy: { spentAt: 'desc' },
      take: 12,
      select: { title: true, amount: true, spentAt: true },
    }),
    prisma.kpiRecord.findMany({
      where: { centerId, userId: teacherId },
      orderBy: { month: 'desc' },
      take: 12,
      select: { month: true, score: true, bonusAmount: true, comment: true },
    }),
  ]);
  return {
    maosh_yozuvlari: salaries.map((s) => ({ nomi: s.title, summa: s.amount, sana: s.spentAt.toISOString().slice(0, 10) })),
    kpi: kpis.map((k) => ({ oy: k.month, ball: k.score, bonus: k.bonusAmount, izoh: clip(k.comment, 160) })),
  };
}

// ---------- Admin / menejer / qabulxona / buxgalter ----------

async function allGroups(centerId: string) {
  const groups = await prisma.group.findMany({
    where: { centerId },
    take: 50,
    select: {
      name: true,
      daysOfWeek: true,
      startTime: true,
      endTime: true,
      isActive: true,
      course: { select: { name: true } },
      teacher: { select: { fullName: true } },
      _count: { select: { students: true } },
    },
  });
  return {
    guruhlar: groups.map((g) => ({
      guruh: g.name,
      kurs: g.course.name,
      ustoz: g.teacher.fullName,
      kunlar: g.daysOfWeek,
      vaqt: `${g.startTime}-${g.endTime}`,
      faol: g.isActive,
      oquvchilar_soni: g._count.students,
    })),
  };
}

async function financeSummary(centerId: string) {
  const month = localMonthString(tashkentNow());
  const { start, end } = monthRangeUtc(month);
  const [inc, exp, students] = await Promise.all([
    // Bekor qilingan to'lovlar hisobga kirmaydi; qaytarilgan summa tushumdan ayriladi (boshqaruv paneli bilan bir xil)
    prisma.payment.aggregate({
      where: { centerId, forMonth: month, voidedAt: null },
      _sum: { amount: true, refundedAmount: true },
      _count: true,
    }),
    prisma.expense.aggregate({ where: { centerId, spentAt: { gte: start, lt: end } }, _sum: { amount: true } }),
    prisma.user.count({ where: { centerId, role: 'STUDENT', isActive: true } }),
  ]);
  return {
    oy: month,
    tushum: (inc._sum.amount ?? 0) - (inc._sum.refundedAmount ?? 0),
    tolovlar_soni: inc._count,
    xarajat: exp._sum.amount ?? 0,
    faol_oquvchilar: students,
  };
}

async function recentPayments(centerId: string) {
  const rows = await prisma.payment.findMany({
    where: { centerId, voidedAt: null },
    orderBy: { paidAt: 'desc' },
    take: LIMIT,
    select: {
      amount: true,
      forMonth: true,
      method: true,
      methodLabel: true,
      paidAt: true,
      student: { select: { fullName: true } },
    },
  });
  return {
    tolovlar: rows.map((r) => ({
      oquvchi: r.student.fullName,
      summa: r.amount,
      oy: r.forMonth,
      usul: methodDisplay(r.method, r.methodLabel),
      sana: r.paidAt.toISOString().slice(0, 10),
    })),
  };
}

async function leadsSummary(centerId: string) {
  const [byStatus, recent] = await Promise.all([
    prisma.lead.groupBy({ by: ['status'], where: { centerId }, _count: true }),
    prisma.lead.findMany({
      where: { centerId },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { fullName: true, courseName: true, status: true, source: true, createdAt: true },
    }),
  ]);
  return {
    holat_boyicha: Object.fromEntries(byStatus.map((b) => [b.status, b._count])),
    songgi_lidlar: recent.map((l) => ({
      ism: l.fullName,
      kurs: l.courseName,
      holat: l.status,
      manba: l.source,
      sana: l.createdAt.toISOString().slice(0, 10),
    })),
  };
}

async function staffList(centerId: string) {
  const users = await prisma.user.findMany({
    where: { centerId, role: { notIn: ['STUDENT', 'PARENT'] }, isActive: true },
    take: 60,
    select: { fullName: true, role: true, branch: { select: { name: true } } },
  });
  return { xodimlar: users.map((u) => ({ ism: u.fullName, rol: u.role, filial: u.branch?.name ?? null })) };
}

async function searchStudents(centerId: string, name: string) {
  if (!name) return { error: 'Ism kiriting' };
  const users = await prisma.user.findMany({
    where: { centerId, role: 'STUDENT', fullName: { contains: name, mode: 'insensitive' } },
    take: 10,
    select: { id: true, fullName: true },
  });
  const links = await prisma.groupStudent.findMany({
    where: { centerId, studentId: { in: users.map((u) => u.id) } },
    select: { studentId: true, group: { select: { name: true } } },
  });
  return {
    natijalar: users.map((u) => ({
      ism: u.fullName,
      guruhlar: links.filter((l) => l.studentId === u.id).map((l) => l.group.name),
    })),
  };
}
