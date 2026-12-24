import { prisma } from '@/lib/prisma';
import {
  dateRangesOverlap,
  describeProblem,
  effectiveSchedule,
  expandGroup,
  findConflicts,
  findScheduleProblems,
  findStudentConflicts,
  formatSchedule,
  isActiveOccurrence,
  weeklyClashes,
  type Conflict,
  type LessonExceptionLike,
  type Occurrence,
  type ScheduleGroup,
  type ExceptionType,
  type WeeklySchedule,
} from '@/lib/group-schedule';

/** Guruh jadvali uchun server tomoni: ma'lumotni yuklash va to'qnashuvlarni tekshirish (faqat o'z markazi doirasida). */

type GroupRow = {
  id: string;
  name: string;
  branchId: string;
  teacherId: string;
  assistantTeacherId: string | null;
  roomId: string | null;
  isActive: boolean;
  daysOfWeek: string;
  startTime: string;
  endTime: string;
  scheduleJson: unknown;
  startDate: string | null;
  endDate: string | null;
};

export function toScheduleGroup(row: GroupRow): ScheduleGroup {
  return {
    id: row.id,
    name: row.name,
    branchId: row.branchId,
    teacherId: row.teacherId,
    assistantTeacherId: row.assistantTeacherId,
    roomId: row.roomId,
    schedule: effectiveSchedule(row),
    startDate: row.startDate,
    endDate: row.endDate,
    isActive: row.isActive,
  };
}

export const GROUP_SCHEDULE_SELECT = {
  id: true,
  name: true,
  branchId: true,
  teacherId: true,
  assistantTeacherId: true,
  roomId: true,
  isActive: true,
  daysOfWeek: true,
  startTime: true,
  endTime: true,
  scheduleJson: true,
  startDate: true,
  endDate: true,
} as const;

export function toExceptionLike(e: {
  id: string;
  groupId: string;
  date: string;
  type: string;
  newDate: string | null;
  startTime: string | null;
  endTime: string | null;
  roomId: string | null;
  teacherId: string | null;
  reason: string | null;
}): LessonExceptionLike {
  return {
    id: e.id,
    groupId: e.groupId,
    date: e.date,
    type: e.type as ExceptionType,
    newDate: e.newDate,
    start: e.startTime,
    end: e.endTime,
    roomId: e.roomId,
    teacherId: e.teacherId,
    reason: e.reason,
  };
}

/**
 * Guruh nomi takrorlanmasligi va (faol guruhlar uchun) haftalik jadvaldagi o'qituvchi/xona to'qnashuvi.
 * Xato matni yoki null.
 */
export async function checkGroupScheduleRules(params: {
  centerId: string;
  excludeId?: string;
  name: string;
  teacherId: string;
  roomId: string | null;
  schedule: WeeklySchedule;
  startDate: string | null;
  endDate: string | null;
  checkSchedule: boolean;
}): Promise<string | null> {
  const { centerId, excludeId, name } = params;
  const sameName = await prisma.group.findFirst({
    where: {
      centerId,
      name: { equals: name.trim(), mode: 'insensitive' },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true },
  });
  if (sameName) return `"${name}" nomli guruh allaqachon mavjud`;
  if (!params.checkSchedule) return null;

  const rows = await prisma.group.findMany({
    where: {
      centerId,
      isActive: true,
      ...(excludeId ? { id: { not: excludeId } } : {}),
      OR: [{ teacherId: params.teacherId }, ...(params.roomId ? [{ roomId: params.roomId }] : [])],
    },
    select: GROUP_SCHEDULE_SELECT,
  });
  const others = rows.map((r) => {
    const g = toScheduleGroup(r);
    return {
      id: g.id,
      name: g.name,
      isActive: g.isActive,
      teacherId: g.teacherId,
      roomId: g.roomId,
      schedule: g.schedule,
      startDate: g.startDate ?? null,
      endDate: g.endDate ?? null,
    };
  });
  const problems = findScheduleProblems(
    {
      teacherId: params.teacherId,
      roomId: params.roomId,
      schedule: params.schedule,
      startDate: params.startDate,
      endDate: params.endDate,
    },
    others
  );
  return problems.length ? describeProblem(problems[0]) : null;
}

export interface CalendarFilter {
  branchId?: string | null;
  teacherId?: string | null;
  roomId?: string | null;
  groupId?: string | null;
}

export interface CalendarData {
  occurrences: Occurrence[];
  conflicts: Conflict[];
}

/** [from, to] oralig'idagi barcha darslar (bayram, bekor, ko'chirish, o'rinbosar, qo'shimcha hisobga olingan) va to'qnashuvlar. */
export async function loadCalendar(
  centerId: string,
  from: string,
  to: string,
  filter: CalendarFilter = {},
  scope?: { onlyTeacherId?: string }
): Promise<CalendarData> {
  const [rows, exceptions, holidays] = await Promise.all([
    prisma.group.findMany({
      where: { centerId, isActive: true },
      select: GROUP_SCHEDULE_SELECT,
    }),
    prisma.lessonException.findMany({
      where: {
        centerId,
        OR: [{ date: { gte: from, lte: to } }, { newDate: { gte: from, lte: to } }],
      },
    }),
    prisma.holiday.findMany({ where: { centerId, date: { gte: from, lte: to } } }),
  ]);
  const groups = rows.map(toScheduleGroup);
  const exLike = exceptions.map(toExceptionLike);
  const hol = holidays.map((h) => ({ date: h.date, name: h.name, branchId: h.branchId }));

  const all = groups.flatMap((g) => expandGroup(g, from, to, exLike, hol));

  // O'quvchi to'qnashuvi uchun a'zolar
  const members = new Map<string, string[]>();
  const gs = await prisma.groupStudent.findMany({
    where: { centerId, groupId: { in: groups.map((g) => g.id) } },
    select: { groupId: true, studentId: true },
  });
  for (const m of gs) {
    const list = members.get(m.groupId) ?? [];
    list.push(m.studentId);
    members.set(m.groupId, list);
  }
  const conflicts = [...findConflicts(all), ...findStudentConflicts(all, members)];

  const wanted = (o: Occurrence): boolean => {
    if (scope?.onlyTeacherId && o.teacherId !== scope.onlyTeacherId && o.assistantTeacherId !== scope.onlyTeacherId) {
      return false;
    }
    if (filter.branchId && o.branchId !== filter.branchId) return false;
    if (filter.teacherId && o.teacherId !== filter.teacherId && o.assistantTeacherId !== filter.teacherId) return false;
    if (filter.roomId && o.roomId !== filter.roomId) return false;
    if (filter.groupId && o.groupId !== filter.groupId) return false;
    return true;
  };
  const occurrences = all.filter(wanted).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const visibleKeys = new Set(occurrences.map((o) => `${o.groupId}|${o.date}|${o.start}`));
  const key = (o: Occurrence) => `${o.groupId}|${o.date}|${o.start}`;
  return {
    occurrences,
    // O'qituvchi roli boshqa o'qituvchilarning guruhlarini ko'rmasligi uchun faqat ikkala dars ham ko'rinadigan to'qnashuvlar
    conflicts: conflicts.filter((c) =>
      scope?.onlyTeacherId
        ? visibleKeys.has(key(c.a)) && visibleKeys.has(key(c.b))
        : visibleKeys.has(key(c.a)) || visibleKeys.has(key(c.b))
    ),
  };
}

/**
 * Yangi dars istisnosi (qo'shimcha/qoplash/ko'chirish/o'rinbosar) shu guruh uchun to'qnashuv keltirib chiqaradimi.
 * `candidate` istisno kiritilgan holda shu guruhning kuniga tegishli to'qnashuvlar matnlarini qaytaradi.
 */
export async function exceptionConflicts(
  centerId: string,
  group: ScheduleGroup,
  candidate: LessonExceptionLike,
  dates: string[]
): Promise<string[]> {
  const from = [...dates].sort()[0];
  const to = [...dates].sort().slice(-1)[0];
  const [rows, exceptions, holidays] = await Promise.all([
    prisma.group.findMany({ where: { centerId, isActive: true }, select: GROUP_SCHEDULE_SELECT }),
    prisma.lessonException.findMany({
      where: { centerId, OR: [{ date: { gte: from, lte: to } }, { newDate: { gte: from, lte: to } }] },
    }),
    prisma.holiday.findMany({ where: { centerId, date: { gte: from, lte: to } } }),
  ]);
  const groups = rows.map(toScheduleGroup);
  if (!groups.some((g) => g.id === group.id)) groups.push(group);
  const exLike = [...exceptions.map(toExceptionLike), candidate];
  const hol = holidays.map((h) => ({ date: h.date, name: h.name, branchId: h.branchId }));
  const all = groups.flatMap((g) => expandGroup(g, from, to, exLike, hol));
  const mine = (o: Occurrence) => o.groupId === group.id && dates.includes(o.date) && isActiveOccurrence(o);
  const messages: string[] = [];
  for (const c of findConflicts(all)) {
    if (!(mine(c.a) || mine(c.b))) continue;
    const other = c.a.groupId === group.id ? c.b : c.a;
    // Guruhning ikkinchi darsi ustma-ust tushsa taqvimda takror karta chiqadi: rad etiladi
    if (other.groupId === group.id) {
      messages.push(`Guruhning ${c.date} kuni ${other.start}–${other.end} da darsi bor. O'qituvchini almashtirish uchun shu darsni ochib "O'rinbosar o'qituvchi"ni tanlang`);
      continue;
    }
    const what = c.type === 'teacher' ? "O'qituvchi" : c.type === 'room' ? 'Xona' : 'Guruh';
    messages.push(`${what} ${c.date} kuni ${other.start}–${other.end} da "${other.groupName}" bilan band`);
  }
  return [...new Set(messages)];
}

/**
 * O'quvchini guruhga qo'shishdan oldin: uning boshqa faol guruhlari bilan haftalik jadvali to'qnashadimi.
 * Xato matni yoki null.
 */
export async function studentScheduleProblem(
  centerId: string,
  studentId: string,
  target: ScheduleGroup,
  ignoreGroupId?: string
): Promise<string | null> {
  const rows = await prisma.group.findMany({
    where: {
      centerId,
      isActive: true,
      id: { notIn: ignoreGroupId ? [target.id, ignoreGroupId] : [target.id] },
      students: { some: { studentId } },
    },
    select: GROUP_SCHEDULE_SELECT,
  });
  for (const r of rows) {
    const g = toScheduleGroup(r);
    if (!dateRangesOverlap({ startDate: g.startDate ?? null, endDate: g.endDate ?? null }, { startDate: target.startDate ?? null, endDate: target.endDate ?? null })) {
      continue;
    }
    const clash = weeklyClashes(target.schedule, g.schedule)[0];
    if (clash) {
      return `O'quvchi shu vaqtda "${g.name}" guruhida o'qiydi (${formatSchedule(g.schedule)})`;
    }
  }
  return null;
}

export async function memberCount(groupId: string): Promise<number> {
  return prisma.groupStudent.count({ where: { groupId } });
}

/**
 * Guruhga o'quvchi qo'shish/ko'chirishdan oldingi umumiy tekshiruv: bitirilgan guruh, sig'im, o'quvchi jadvali.
 * `full: true` — guruh to'lgan (kutish ro'yxatiga qo'shish mumkin).
 */
export async function enrollGuard(
  centerId: string,
  groupId: string,
  studentId: string,
  ignoreGroupId?: string
): Promise<{ ok: true } | { ok: false; error: string; full: boolean }> {
  const row = await prisma.group.findFirst({
    where: { id: groupId, centerId },
    select: { ...GROUP_SCHEDULE_SELECT, capacity: true, academicStatus: true },
  });
  if (!row) return { ok: false, error: 'Guruh topilmadi', full: false };
  if (row.academicStatus === 'GRADUATED') {
    return { ok: false, error: "Bitirilgan guruhga o'quvchi qo'shib bo'lmaydi", full: false };
  }
  if (row.capacity !== null) {
    const count = await memberCount(groupId);
    if (count >= row.capacity) {
      return { ok: false, error: `Guruh to'lgan (${count}/${row.capacity}). Kutish ro'yxatiga qo'shing`, full: true };
    }
  }
  const problem = await studentScheduleProblem(centerId, studentId, toScheduleGroup(row), ignoreGroupId);
  if (problem) return { ok: false, error: problem, full: false };
  return { ok: true };
}
