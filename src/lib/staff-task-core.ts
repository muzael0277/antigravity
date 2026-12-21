import { addDays, isYmd } from './group-schedule.ts';

/**
 * Phase 12 — xodim vazifalari (sof mantiq, DB va `@/` yo'q). O'quvchi uy vazifalaridan (Assignment) alohida.
 * Sanalar Asia/Tashkent bo'yicha YYYY-MM-DD qatori.
 */

export const TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'WAITING', 'DONE', 'CANCELLED'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export const RECURRENCES = ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'] as const;
export type Recurrence = (typeof RECURRENCES)[number];

export const STATUS_LABELS: Record<TaskStatus, string> = {
  TODO: 'Bajarilishi kerak',
  IN_PROGRESS: 'Jarayonda',
  WAITING: 'Kutilmoqda',
  DONE: 'Bajarildi',
  CANCELLED: 'Bekor qilindi',
};
export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  LOW: 'Past',
  MEDIUM: "O'rta",
  HIGH: 'Yuqori',
  URGENT: 'Shoshilinch',
};
export const RECURRENCE_LABELS: Record<Recurrence, string> = {
  NONE: 'Takrorlanmaydi',
  DAILY: 'Har kuni',
  WEEKLY: 'Har hafta',
  MONTHLY: 'Har oy',
};

export const isStatus = (v: unknown): v is TaskStatus => (TASK_STATUSES as readonly unknown[]).includes(v);
export const isPriority = (v: unknown): v is TaskPriority => (TASK_PRIORITIES as readonly unknown[]).includes(v);
export const isRecurrence = (v: unknown): v is Recurrence => (RECURRENCES as readonly unknown[]).includes(v);

/** Yopilgan (faol bo'lmagan) holatlar */
export const isClosed = (s: string): boolean => s === 'DONE' || s === 'CANCELLED';

export interface TaskInput {
  title: string;
  description: string | null;
  priority: TaskPriority;
  dueDate: string | null;
  assigneeId: string | null;
  participantIds: string[];
  leadId: string | null;
  studentId: string | null;
  groupId: string | null;
  recurrence: Recurrence;
  recurrenceEnd: string | null;
}

const str = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};
const idOrNull = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 64) : null);

/** Yaratish uchun kirishni tekshiradi. Qisman yangilash (PATCH) uchun `partial: true`. */
export function parseTaskInput(
  raw: Record<string, unknown>,
  opts: { partial?: boolean } = {}
): { ok: true; value: Partial<TaskInput> & { title?: string } } | { ok: false; error: string } {
  const partial = !!opts.partial;
  const out: Partial<TaskInput> = {};
  if (!partial || raw.title !== undefined) {
    const title = str(raw.title, 200);
    if (!title) return { ok: false, error: 'Vazifa nomini kiriting' };
    out.title = title;
  }
  if (raw.description !== undefined) out.description = str(raw.description, 4000);
  if (raw.priority !== undefined) {
    if (!isPriority(raw.priority)) return { ok: false, error: "Ustuvorlik noto'g'ri" };
    out.priority = raw.priority;
  } else if (!partial) out.priority = 'MEDIUM';
  if (raw.dueDate !== undefined) {
    if (raw.dueDate === null || raw.dueDate === '') out.dueDate = null;
    else if (isYmd(raw.dueDate)) out.dueDate = raw.dueDate;
    else return { ok: false, error: "Muddat sanasi noto'g'ri (YYYY-MM-DD)" };
  } else if (!partial) out.dueDate = null;
  if (raw.assigneeId !== undefined) out.assigneeId = idOrNull(raw.assigneeId);
  if (raw.participantIds !== undefined) {
    if (!Array.isArray(raw.participantIds)) return { ok: false, error: "Ishtirokchilar ro'yxati noto'g'ri" };
    out.participantIds = [...new Set(raw.participantIds.map(idOrNull).filter((x): x is string => !!x))].slice(0, 20);
  }
  for (const k of ['leadId', 'studentId', 'groupId'] as const) {
    if (raw[k] !== undefined) out[k] = idOrNull(raw[k]);
  }
  if (raw.recurrence !== undefined) {
    if (!isRecurrence(raw.recurrence)) return { ok: false, error: "Takrorlanish turi noto'g'ri" };
    out.recurrence = raw.recurrence;
  } else if (!partial) out.recurrence = 'NONE';
  if (raw.recurrenceEnd !== undefined) {
    if (raw.recurrenceEnd === null || raw.recurrenceEnd === '') out.recurrenceEnd = null;
    else if (isYmd(raw.recurrenceEnd)) out.recurrenceEnd = raw.recurrenceEnd;
    else return { ok: false, error: "Takrorlanish tugash sanasi noto'g'ri" };
  }
  if (!partial) {
    out.participantIds ??= [];
    out.assigneeId ??= null;
    out.leadId ??= null;
    out.studentId ??= null;
    out.groupId ??= null;
    out.description ??= null;
    out.recurrenceEnd ??= null;
  }
  if ((out.recurrence ?? 'NONE') !== 'NONE' && partial === false && !out.dueDate) {
    return { ok: false, error: 'Takrorlanuvchi vazifa uchun muddat sanasi kerak' };
  }
  if (out.recurrenceEnd && out.dueDate && out.recurrenceEnd < out.dueDate) {
    return { ok: false, error: 'Takrorlanish tugashi muddatdan oldin bo‘lishi mumkin emas' };
  }
  return { ok: true, value: out };
}

/** Oy qo'shish (kun oy oxiridan oshsa, oyning oxirgi kuniga tushadi: 31-yanvar → 28/29-fevral) */
export function addMonths(ymd: string, n: number): string {
  const y = Number(ymd.slice(0, 4));
  const m = Number(ymd.slice(5, 7)) - 1 + n;
  const d = Number(ymd.slice(8, 10));
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  return `${String(yy).padStart(4, '0')}-${String(mm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/**
 * Takrorlanuvchi vazifaning keyingi muddati. `base` — joriy muddat; kechikib bajarilgan bo'lsa ham
 * jadval siljimaydi (keyingi muddat doim bugundan keyin bo'lishi uchun oldinga suriladi).
 * Tugash sanasidan oshsa yoki takrorlanmasa — null.
 */
export function nextDueDate(
  base: string,
  recurrence: string,
  recurrenceEnd: string | null,
  today: string
): string | null {
  if (!isYmd(base)) return null;
  let next = base;
  const step = (d: string, i: number): string | null =>
    recurrence === 'DAILY' ? addDays(d, 1) : recurrence === 'WEEKLY' ? addDays(d, 7) : recurrence === 'MONTHLY' ? addMonths(base, i) : null;
  let i = 1;
  for (let guard = 0; guard < 1000; guard++, i++) {
    const n = step(next, i);
    if (!n) return null;
    next = n;
    if (next > today) break;
  }
  if (next <= base) return null;
  if (recurrenceEnd && next > recurrenceEnd) return null;
  return next;
}

export const isOverdue = (dueDate: string | null, status: string, today: string): boolean =>
  !!dueDate && !isClosed(status) && dueDate < today;

/** Muddat: -n = n kun kechikkan, 0 = bugun, n = n kundan keyin */
export function daysUntilDue(dueDate: string | null, today: string): number | null {
  if (!dueDate || !isYmd(dueDate) || !isYmd(today)) return null;
  return Math.round((Date.parse(`${dueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
}

/** Eslatma kerakmi: faol, muddat bugun/ertaga/o'tgan va bugun hali eslatilmagan */
export function needsReminder(
  t: { status: string; dueDate: string | null; lastReminderOn: string | null },
  today: string
): 'DUE_TODAY' | 'DUE_TOMORROW' | 'OVERDUE' | null {
  if (isClosed(t.status) || !t.dueDate || t.lastReminderOn === today) return null;
  const d = daysUntilDue(t.dueDate, today);
  if (d === null) return null;
  if (d < 0) return 'OVERDUE';
  if (d === 0) return 'DUE_TODAY';
  if (d === 1) return 'DUE_TOMORROW';
  return null;
}

const PRIORITY_RANK: Record<string, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
/** Kanban ustun ichidagi tartib: shoshilinch avval, so'ng muddat bo'yicha, muddatsizlar oxirida */
export function sortTasks<T extends { priority: string; dueDate: string | null; createdAt: string | Date }>(list: T[]): T[] {
  return [...list].sort(
    (a, b) =>
      (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) ||
      (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') ||
      String(a.createdAt).localeCompare(String(b.createdAt))
  );
}

export interface TaskStats {
  total: number;
  open: number;
  done: number;
  overdue: number;
  doneOnTime: number;
  onTimePercent: number | null;
}

/** Bajarilganlar orasidan muddatida bajarilgani ulushi (muddatsizlar muddatida hisoblanadi) */
export function taskStats(
  tasks: { status: string; dueDate: string | null; completedYmd?: string | null }[],
  today: string
): TaskStats {
  let open = 0, done = 0, overdue = 0, doneOnTime = 0, total = 0;
  for (const t of tasks) {
    if (t.status === 'CANCELLED') continue;
    total++;
    if (t.status === 'DONE') {
      done++;
      if (!t.dueDate || !t.completedYmd || t.completedYmd <= t.dueDate) doneOnTime++;
    } else {
      open++;
      if (isOverdue(t.dueDate, t.status, today)) overdue++;
    }
  }
  return { total, open, done, overdue, doneOnTime, onTimePercent: done ? Math.round((doneOnTime / done) * 100) : null };
}

export function reminderText(kind: 'DUE_TODAY' | 'DUE_TOMORROW' | 'OVERDUE', title: string): string {
  const head = kind === 'OVERDUE' ? "⏰ Vazifa muddati o'tgan" : kind === 'DUE_TODAY' ? '📌 Vazifa muddati bugun' : '📌 Vazifa muddati ertaga';
  return `${head}: ${title}`;
}
