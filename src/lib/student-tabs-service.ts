/**
 * O'quvchi profili tablari uchun ma'lumot yuklovchilar (DB bilan). Hisob-kitoblar — student-tabs.ts (sof).
 * Hamma so'rov `centerId` bilan cheklangan; ruxsat tekshiruvi marshrutda (`TAB_NEEDS`).
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { todayYmd } from '@/lib/billing-service';
import {
  type LessonRecord,
  averageOf,
  percentOf,
  summarizeAttendance,
  summarizeHomeworkGrades,
  summarizeScores,
} from '@/lib/student-tabs';

/** Bir o'quvchining darslari bo'yicha ko'pi bilan shuncha yozuv o'qiladi (hisob-kitob uchun) */
const MAX_LESSON_ROWS = 3000;
/** Ro'yxatda ko'rsatiladigan eng so'nggi yozuvlar soni */
const LIST_LIMIT = 100;

/**
 * Ma'lumot doirasi: `null` — cheklov yo'q; ro'yxat — faqat shu guruhlar. O'qituvchi faqat o'zi dars beradigan
 * guruhlardagi yozuvlarni ko'radi (mavjud davomat va topshiriqlar API'laridagi qoida bilan bir xil).
 */
export type GroupScope = readonly string[] | null;

const inGroups = (scope: GroupScope) => (scope ? { groupId: { in: [...scope] } } : {});

interface LessonItem extends LessonRecord {
  id: string;
  lessonDate: string;
  topic: string | null;
  comment: string | null;
}

async function loadLessonItems(centerId: string, studentId: string, scope: GroupScope) {
  const rows = await prisma.attendance.findMany({
    where: { centerId, studentId, ...(scope ? { lesson: inGroups(scope) } : {}) },
    orderBy: [{ lesson: { lessonDate: 'desc' } }, { createdAt: 'desc' }],
    take: MAX_LESSON_ROWS + 1,
    select: {
      id: true,
      status: true,
      score: true,
      homeworkGrade: true,
      comment: true,
      lesson: { select: { lessonDate: true, topic: true, groupId: true, group: { select: { name: true } } } },
    },
  });
  const items: LessonItem[] = rows.slice(0, MAX_LESSON_ROWS).map((r) => ({
    id: r.id,
    status: r.status,
    score: r.score,
    homeworkGrade: r.homeworkGrade,
    comment: r.comment,
    lessonDate: r.lesson.lessonDate,
    topic: r.lesson.topic,
    groupId: r.lesson.groupId,
    groupName: r.lesson.group.name,
  }));
  return { items, truncated: rows.length > MAX_LESSON_ROWS };
}

// ---------------------------------------------------------------------------
// Davomat va baholar
// ---------------------------------------------------------------------------

export async function loadAttendanceTab(centerId: string, studentId: string, scope: GroupScope = null) {
  const { items, truncated } = await loadLessonItems(centerId, studentId, scope);
  return {
    summary: summarizeAttendance(items),
    items: items
      .slice(0, LIST_LIMIT)
      .map(({ id, lessonDate, groupName, topic, status, comment }) => ({ id, lessonDate, groupName, topic, status, comment })),
    truncated,
  };
}

export async function loadGradesTab(centerId: string, studentId: string, scope: GroupScope = null) {
  const { items, truncated } = await loadLessonItems(centerId, studentId, scope);
  return {
    summary: summarizeScores(items),
    items: items
      .filter((r) => r.score !== null)
      .slice(0, LIST_LIMIT)
      .map(({ id, lessonDate, groupName, topic, score }) => ({ id, lessonDate, groupName, topic, score })),
    truncated,
  };
}

// ---------------------------------------------------------------------------
// Uy vazifalari
// ---------------------------------------------------------------------------

export async function loadHomeworkTab(centerId: string, studentId: string, scope: GroupScope = null) {
  const today = todayYmd();
  const homework = { centerId, studentId, assignment: { type: 'HOMEWORK' as const, ...inGroups(scope) } };
  const [lessons, submissions, submittedTotal, enrollments, candidates] = await Promise.all([
    loadLessonItems(centerId, studentId, scope),
    prisma.assignmentSubmission.findMany({
      where: homework,
      orderBy: { submittedAt: 'desc' },
      take: LIST_LIMIT,
      select: {
        id: true,
        score: true,
        homeworkGrade: true,
        teacherComment: true,
        submittedAt: true,
        gradedAt: true,
        assignment: { select: { id: true, title: true, dueDate: true, group: { select: { name: true } } } },
      },
    }),
    prisma.assignmentSubmission.count({ where: homework }),
    prisma.groupStudent.findMany({
      where: { centerId, studentId, group: { isActive: true } },
      select: { groupId: true, joinedAt: true },
    }),
    // Hozirgi faol guruhlardagi, o'quvchi hali topshirmagan vazifalar
    prisma.assignment.findMany({
      where: {
        centerId,
        type: 'HOMEWORK',
        ...inGroups(scope),
        group: { isActive: true, students: { some: { studentId } } },
        submissions: { none: { studentId } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: { id: true, title: true, dueDate: true, createdAt: true, groupId: true, group: { select: { name: true } } },
    }),
  ]);

  // O'quvchi guruhga qo'shilishidan oldin berilgan vazifalar "topshirilmagan" hisoblanmaydi
  const joinedAt = new Map(enrollments.map((e) => [e.groupId, e.joinedAt]));
  const pending = candidates
    .filter((a) => {
      const joined = joinedAt.get(a.groupId);
      return !joined || a.createdAt >= joined;
    })
    .slice(0, 50)
    .map((a) => ({
      id: a.id,
      title: a.title,
      groupName: a.group.name,
      dueDate: a.dueDate,
      overdue: !!a.dueDate && a.dueDate < today,
    }));

  const scores = submissions.flatMap((s) => (s.score === null ? [] : [s.score]));
  return {
    summary: {
      submitted: submittedTotal,
      graded: submissions.filter((s) => s.score !== null || s.homeworkGrade !== null).length,
      averageScore: averageOf(scores),
      pending: pending.length,
      overdue: pending.filter((p) => p.overdue).length,
    },
    lessonGrades: {
      counts: summarizeHomeworkGrades(lessons.items),
      items: lessons.items
        .filter((r) => r.homeworkGrade !== null)
        .slice(0, LIST_LIMIT)
        .map(({ id, lessonDate, groupName, topic, homeworkGrade }) => ({ id, lessonDate, groupName, topic, homeworkGrade })),
    },
    submissions: submissions.map((s) => ({
      id: s.id,
      title: s.assignment.title,
      groupName: s.assignment.group.name,
      dueDate: s.assignment.dueDate,
      submittedAt: s.submittedAt.toISOString(),
      gradedAt: s.gradedAt ? s.gradedAt.toISOString() : null,
      score: s.score,
      homeworkGrade: s.homeworkGrade,
      teacherComment: s.teacherComment,
    })),
    pending,
    truncated: lessons.truncated,
  };
}

// ---------------------------------------------------------------------------
// Onlayn testlar
// ---------------------------------------------------------------------------

export async function loadOnlineTestsTab(centerId: string, studentId: string, scope: GroupScope = null) {
  const [attempts, legacy] = await Promise.all([
    prisma.quizAttempt.findMany({
      where: { centerId, studentId, ...(scope ? { assignment: inGroups(scope) } : {}) },
      orderBy: { startedAt: 'desc' },
      take: LIST_LIMIT,
      select: {
        id: true,
        assignmentId: true,
        attemptNo: true,
        status: true,
        startedAt: true,
        submittedAt: true,
        percent: true,
        passed: true,
        correctCount: true,
        totalCount: true,
        autoFinished: true,
        assignment: { select: { title: true, group: { select: { name: true } } } },
      },
    }),
    // Urinishlar tizimidan oldingi testlar: topshiriq yozuvida faqat to'g'ri javoblar soni bor
    prisma.assignmentSubmission.findMany({
      where: { centerId, studentId, assignment: { type: 'QUIZ', ...inGroups(scope) } },
      orderBy: { submittedAt: 'desc' },
      take: LIST_LIMIT,
      select: {
        id: true,
        assignmentId: true,
        quizCorrectCount: true,
        quizTotalCount: true,
        submittedAt: true,
        assignment: { select: { title: true, group: { select: { name: true } } } },
      },
    }),
  ]);

  const withAttempts = new Set(attempts.map((a) => a.assignmentId));
  const items = [
    ...attempts.map((a) => ({
      id: a.id,
      source: 'ATTEMPT' as const,
      title: a.assignment.title,
      groupName: a.assignment.group.name,
      attemptNo: a.attemptNo,
      status: a.status,
      date: (a.submittedAt ?? a.startedAt).toISOString(),
      percent: a.percent === null ? null : Math.round(a.percent),
      correct: a.correctCount,
      total: a.totalCount,
      passed: a.passed,
      autoFinished: a.autoFinished,
    })),
    ...legacy
      .filter((l) => !withAttempts.has(l.assignmentId))
      .map((l) => ({
        id: l.id,
        source: 'LEGACY' as const,
        title: l.assignment.title,
        groupName: l.assignment.group.name,
        attemptNo: 1,
        status: 'SUBMITTED',
        date: l.submittedAt.toISOString(),
        percent: percentOf(l.quizCorrectCount, l.quizTotalCount),
        correct: l.quizCorrectCount,
        total: l.quizTotalCount,
        passed: null as boolean | null,
        autoFinished: false,
      })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const finished = items.filter((i) => i.status === 'SUBMITTED');
  const percents = finished.flatMap((i) => (i.percent === null ? [] : [i.percent]));
  return {
    summary: {
      attempts: items.length,
      finished: finished.length,
      averagePercent: percents.length ? Math.round(percents.reduce((sum, p) => sum + p, 0) / percents.length) : null,
      passed: finished.filter((i) => i.passed === true).length,
    },
    items,
  };
}

// ---------------------------------------------------------------------------
// Xabarlar
// ---------------------------------------------------------------------------

export async function loadCommunicationsTab(centerId: string, studentId: string) {
  // `studentId` — xabar kim haqida (ota-onaga yuborilganlar ham), `userId` — o'quvchining o'ziga yuborilgan
  const where: Prisma.MessageLogWhereInput = { centerId, OR: [{ studentId }, { userId: studentId }] };
  const [rows, total] = await Promise.all([
    prisma.messageLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: LIST_LIMIT,
      select: {
        id: true,
        channel: true,
        kind: true,
        event: true,
        recipientType: true,
        recipientName: true,
        phone: true,
        text: true,
        status: true,
        error: true,
        createdAt: true,
        sentAt: true,
      },
    }),
    prisma.messageLog.count({ where }),
  ]);
  return { total, items: rows.map((m) => ({ ...m, text: m.text.slice(0, 1000) })) };
}

// ---------------------------------------------------------------------------
// Faoliyat tarixi (audit jurnali)
// ---------------------------------------------------------------------------

/**
 * O'quvchiga tegishli jurnal yozuvlari: profil/holat/kontakt/izoh/hujjat (entityType = Student),
 * guruhga qo'shish, ko'chirish va chiqarish (GroupStudent) hamda to'lovlar (Payment). Faqat qisqa matn
 * qaytariladi: o'zgargan qiymatlar (before/after) jurnal sahifasida ko'riladi.
 */
export async function loadActivityTab(centerId: string, studentId: string) {
  const payments = await prisma.payment.findMany({
    where: { centerId, studentId },
    orderBy: { paidAt: 'desc' },
    take: 500,
    select: { id: true },
  });
  const or: Prisma.AuditLogWhereInput[] = [
    { entityType: 'Student', entityId: studentId },
    { entityType: 'GroupStudent', entityId: { endsWith: `:${studentId}` } },
    { entityType: 'GroupStudent', after: { path: ['studentId'], equals: studentId } },
    { entityType: 'GroupStudent', before: { path: ['studentId'], equals: studentId } },
  ];
  if (payments.length > 0) or.push({ entityType: 'Payment', entityId: { in: payments.map((p) => p.id) } });

  const items = await prisma.auditLog.findMany({
    where: { centerId, OR: or },
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: {
      id: true,
      createdAt: true,
      actorName: true,
      actorRole: true,
      section: true,
      action: true,
      entityType: true,
      summary: true,
    },
  });
  return { items };
}
