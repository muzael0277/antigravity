/**
 * Phase 8 — "Sinov darslari" (Trial Lessons) uchun SOF mantiq.
 * Bazaga va `@/` aliaslariga murojaat yo'q: serverda, klient komponentlarida va `node --test` da ishlaydi.
 *
 * Biznes sanalar: `Asia/Tashkent` (UTC+5, yozgi vaqt yo'q).
 *
 * 7 ta tab qoidalari (`matchesTrialTab` — bekor qilingan (`CANCELLED`) sinovlar hech bir tabga kirmaydi):
 * 1. `upcoming` (Kelgusi)          — `status === 'SCHEDULED'`, `scheduledAt > now`, o'quvchiga aylanmagan va lid `LOST` emas.
 * 2. `today`    (Bugun)            — `scheduledAt` ning `Asia/Tashkent` sanasi `now` ning `Asia/Tashkent` sanasiga teng (`status !== 'CANCELLED'`).
 * 3. `completed`(Tugagan)          — `scheduledAt <= now` YOKI davomat natijasi belgilangan (`ATTENDED` | `ABSENT`), `status !== 'CANCELLED'`.
 * 4. `attended` (Qatnashgan)       — `status === 'ATTENDED'`.
 * 5. `absent`   (Kelmagan)         — `status === 'ABSENT'`.
 * 6. `converted`(O'quvchiga aylangan) — `studentId` yoki lidning `convertedStudentId` si bor (`status !== 'CANCELLED'`).
 * 7. `rejected` (Rad etilgan)      — o'quvchiga aylanmagan va lid holati `LOST` (`status !== 'CANCELLED'`).
 */
import { occupancy } from './group-schedule.ts';

export type ParseResult<T> = { ok: true; data: T } | { ok: false; error: string };

export const TRIAL_STATUSES = ['SCHEDULED', 'ATTENDED', 'ABSENT', 'CANCELLED'] as const;
export type TrialStatus = (typeof TRIAL_STATUSES)[number];

export const TRIAL_STATUS_LABELS: Record<TrialStatus, string> = {
  SCHEDULED: 'Rejalashtirilgan',
  ATTENDED: 'Qatnashdi',
  ABSENT: 'Kelmadi',
  CANCELLED: 'Bekor qilingan',
};

export const TRIAL_TABS = ['upcoming', 'today', 'completed', 'attended', 'absent', 'converted', 'rejected'] as const;
export type TrialTab = (typeof TRIAL_TABS)[number];

export const TRIAL_TAB_LABELS: Record<TrialTab, string> = {
  upcoming: 'Kelgusi',
  today: 'Bugun',
  completed: 'Tugagan',
  attended: 'Qatnashgan',
  absent: 'Kelmagan',
  converted: "O'quvchiga aylangan",
  rejected: 'Rad etilgan',
};

export type TrialLeadStatus = 'NEW' | 'CONTACTED' | 'TRIAL' | 'ENROLLED' | 'LOST';

export const CONVERSION_STATES = ['PENDING', 'CONVERTED', 'REJECTED', 'CANCELLED'] as const;
export type ConversionState = (typeof CONVERSION_STATES)[number];

export const CONVERSION_STATE_LABELS: Record<ConversionState, string> = {
  PENDING: 'Jarayonda',
  CONVERTED: "O'quvchi bo'ldi",
  REJECTED: 'Rad etilgan',
  CANCELLED: 'Bekor qilingan',
};

export type FollowUpUrgency = 'NONE' | 'OVERDUE' | 'TODAY' | 'FUTURE';

export const FOLLOWUP_URGENCY_LABELS: Record<FollowUpUrgency, string> = {
  NONE: '—',
  OVERDUE: "Muddati o'tgan",
  TODAY: 'Bugun',
  FUTURE: 'Rejada',
};

// ---------------------------------------------------------------------------
// Asia/Tashkent (UTC+5) vaqt yordamchilari
// ---------------------------------------------------------------------------

export const TASHKENT_OFFSET_MS = 5 * 3600 * 1000;
const DAY_MS = 86_400_000;
const PAST_GRACE_MS = 60_000;
const ADMIN_PAST_MAX_DAYS = 90;
const FUTURE_MAX_DAYS = 366;

const pad2 = (n: number): string => String(n).padStart(2, '0');

function toMs(input: Date | string | number): number {
  return input instanceof Date ? input.getTime() : typeof input === 'number' ? input : new Date(input).getTime();
}

/** Istalgan vaqtni Asia/Tashkent (UTC+5) bo'yicha `YYYY-MM-DD` satriga o'giradi */
export function tashkentYmd(input: Date | string | number): string {
  const ms = toMs(input);
  if (Number.isNaN(ms)) return '';
  return new Date(ms + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
}

/** Istalgan vaqtni Asia/Tashkent (UTC+5) bo'yicha `HH:MM` satriga o'giradi */
export function tashkentTime(input: Date | string | number): string {
  const ms = toMs(input);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms + TASHKENT_OFFSET_MS);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

/** Haqiqiy kalendar sanasi (`YYYY-MM-DD`, masalan 2026-02-30 rad etiladi) */
export function isValidYmd(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Toshkent kuni `YYYY-MM-DD` ning UTC boshlanish vaqti (`00:00:00.000+05:00`) */
export function tashkentDayStartUtc(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, -5, 0, 0, 0));
}

/** Filtr uchun Toshkent sana oralig'i `[from, to]` → UTC `[gte, lt)` */
export function parseTashkentDateRange(
  fromRaw?: string | null,
  toRaw?: string | null
): ParseResult<{ gte?: Date; lt?: Date }> {
  const from = fromRaw ? fromRaw.trim() : '';
  const to = toRaw ? toRaw.trim() : '';
  if (from && !isValidYmd(from)) return { ok: false, error: "Boshlanish sanasi noto'g'ri (YYYY-MM-DD)" };
  if (to && !isValidYmd(to)) return { ok: false, error: "Tugash sanasi noto'g'ri (YYYY-MM-DD)" };
  if (from && to && to < from) return { ok: false, error: "Tugash sanasi boshlanish sanasidan oldin bo'lmasin" };
  const out: { gte?: Date; lt?: Date } = {};
  if (from) out.gte = tashkentDayStartUtc(from);
  if (to) out.lt = new Date(tashkentDayStartUtc(to).getTime() + DAY_MS);
  return { ok: true, data: out };
}

export function addMinutesHhmm(hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  const total = Math.min(23 * 60 + 59, Math.max(0, h * 60 + m + minutes));
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}

export function timesOverlap(startA: string, endA: string, startB: string, endB: string): boolean {
  return startA < endB && startB < endA;
}

// ---------------------------------------------------------------------------
// 7 ta tab qoidalari, hisoblagichlar, konversiya va eslatma holati
// ---------------------------------------------------------------------------

export interface TrialTabRow {
  status: string;
  scheduledAt: Date | string;
  studentId?: string | null;
  leadConvertedStudentId?: string | null;
  leadStatus: TrialLeadStatus;
}

export function isTrialTab(v: unknown): v is TrialTab {
  return typeof v === 'string' && (TRIAL_TABS as readonly string[]).includes(v);
}

export function isTrialStatus(v: unknown): v is TrialStatus {
  return typeof v === 'string' && (TRIAL_STATUSES as readonly string[]).includes(v);
}

export function effectiveStudentId(row: Pick<TrialTabRow, 'studentId' | 'leadConvertedStudentId'>): string | null {
  return row.studentId || row.leadConvertedStudentId || null;
}

export function conversionStateOf(row: TrialTabRow): ConversionState {
  if (effectiveStudentId(row)) return 'CONVERTED';
  if (row.leadStatus === 'LOST') return 'REJECTED';
  if (row.status === 'CANCELLED') return 'CANCELLED';
  return 'PENDING';
}

/** Bitta sinov darsi berilgan tabga mos keladimi */
export function matchesTrialTab(row: TrialTabRow, tab: TrialTab, now: Date): boolean {
  if (row.status === 'CANCELLED') return false;
  const schedMs = toMs(row.scheduledAt);
  if (Number.isNaN(schedMs)) return false;
  const nowMs = now.getTime();
  const converted = Boolean(effectiveStudentId(row));
  const rejected = !converted && row.leadStatus === 'LOST';

  switch (tab) {
    case 'upcoming':
      return row.status === 'SCHEDULED' && schedMs > nowMs && !converted && !rejected;
    case 'today':
      return tashkentYmd(schedMs) === tashkentYmd(nowMs);
    case 'completed':
      return schedMs <= nowMs || row.status === 'ATTENDED' || row.status === 'ABSENT';
    case 'attended':
      return row.status === 'ATTENDED';
    case 'absent':
      return row.status === 'ABSENT';
    case 'converted':
      return converted;
    case 'rejected':
      return rejected;
  }
}

export type TrialTabCounts = Record<TrialTab, number>;

export function countTrialTabs(rows: readonly TrialTabRow[], now: Date): TrialTabCounts {
  const counts: TrialTabCounts = {
    upcoming: 0,
    today: 0,
    completed: 0,
    attended: 0,
    absent: 0,
    converted: 0,
    rejected: 0,
  };
  for (const r of rows) {
    for (const tab of TRIAL_TABS) {
      if (matchesTrialTab(r, tab, now)) counts[tab]++;
    }
  }
  return counts;
}

/** Keyingi bog'lanish (follow-up) muddati holati (`Asia/Tashkent` bo'yicha) */
export function followUpUrgency(followUpAt: Date | string | null | undefined, now: Date): FollowUpUrgency {
  if (!followUpAt) return 'NONE';
  const ms = toMs(followUpAt);
  if (Number.isNaN(ms)) return 'NONE';
  if (ms <= now.getTime()) return 'OVERDUE';
  if (tashkentYmd(ms) === tashkentYmd(now)) return 'TODAY';
  return 'FUTURE';
}

// ---------------------------------------------------------------------------
// Kiritishni tekshirish (yozish, tahrirlash, davomat natijasi, rad etish)
// ---------------------------------------------------------------------------

const clean = (v: unknown, max: number): string | null => {
  if (v === undefined || v === null) return null;
  const s = (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '').trim().replace(/\s+/g, ' ');
  return s ? s.slice(0, max) : null;
};

const cleanId = (v: unknown): string | null => {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).trim();
  return s && s.length <= 64 ? s : null;
};

export function parseScheduledAt(
  raw: unknown,
  now: Date,
  opts?: { isAdmin?: boolean; allowPast?: boolean }
): ParseResult<Date> {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: false, error: 'Sinov darsi vaqtini kiriting' };
  }
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime())) return { ok: false, error: "Sinov darsi vaqti noto'g'ri" };
  const nowMs = now.getTime();
  if (d.getTime() > nowMs + FUTURE_MAX_DAYS * DAY_MS) {
    return { ok: false, error: "Sinov darsi vaqti bir yildan uzoq bo'lmasin" };
  }
  if (d.getTime() < nowMs - PAST_GRACE_MS) {
    if (opts?.isAdmin && opts?.allowPast) {
      if (d.getTime() < nowMs - ADMIN_PAST_MAX_DAYS * DAY_MS) {
        return { ok: false, error: `O'tmishdagi tuzatish ${ADMIN_PAST_MAX_DAYS} kundan oshmasin` };
      }
      return { ok: true, data: d };
    }
    return { ok: false, error: "O'tmishdagi vaqtga yangi sinov darsi yozib bo'lmaydi" };
  }
  return { ok: true, data: d };
}

export function parseTrialFollowUp(
  body: Record<string, unknown>,
  now: Date
): ParseResult<{ followUpAt?: Date | null; followUpNote?: string | null }> {
  const out: { followUpAt?: Date | null; followUpNote?: string | null } = {};
  if (body.followUpAt !== undefined) {
    if (body.followUpAt === null || body.followUpAt === '') {
      out.followUpAt = null;
    } else {
      const d = new Date(String(body.followUpAt));
      if (Number.isNaN(d.getTime())) return { ok: false, error: "Keyingi bog'lanish vaqti noto'g'ri" };
      if (d.getTime() < now.getTime() - PAST_GRACE_MS) {
        return { ok: false, error: "Keyingi bog'lanish vaqti o'tmishda bo'lmasin" };
      }
      if (d.getTime() > now.getTime() + FUTURE_MAX_DAYS * DAY_MS) {
        return { ok: false, error: "Keyingi bog'lanish vaqti bir yildan uzoq bo'lmasin" };
      }
      out.followUpAt = d;
    }
  }
  if (body.followUpNote !== undefined) out.followUpNote = clean(body.followUpNote, 300);
  if (out.followUpAt === null) out.followUpNote = null;
  return { ok: true, data: out };
}

export interface CreateTrialInput {
  leadId: string;
  scheduledAt: Date;
  groupId: string | null;
  teacherId: string | null;
  branchId: string | null;
  courseName: string | null;
  responsibleId: string | null;
  followUpAt: Date | null;
  followUpNote: string | null;
  resultNote: string | null;
}

export function parseCreateTrialInput(
  body: Record<string, unknown>,
  now: Date,
  opts?: { isAdmin?: boolean }
): ParseResult<CreateTrialInput> {
  const leadId = cleanId(body.leadId);
  if (!leadId) return { ok: false, error: 'Lidni tanlang' };
  const sched = parseScheduledAt(body.scheduledAt, now, {
    isAdmin: opts?.isAdmin,
    allowPast: body.allowPast === true,
  });
  if (!sched.ok) return sched;
  const fu = parseTrialFollowUp(body, now);
  if (!fu.ok) return fu;
  return {
    ok: true,
    data: {
      leadId,
      scheduledAt: sched.data,
      groupId: cleanId(body.groupId),
      teacherId: cleanId(body.teacherId),
      branchId: cleanId(body.branchId),
      courseName: clean(body.courseName, 120),
      responsibleId: cleanId(body.responsibleId),
      followUpAt: fu.data.followUpAt ?? null,
      followUpNote: fu.data.followUpNote ?? null,
      resultNote: clean(body.resultNote ?? body.note, 500),
    },
  };
}

export interface UpdateTrialInput {
  scheduledAt?: Date;
  groupId?: string | null;
  teacherId?: string | null;
  branchId?: string | null;
  courseName?: string | null;
  responsibleId?: string | null;
  followUpAt?: Date | null;
  followUpNote?: string | null;
  resultNote?: string | null;
}

export function parseUpdateTrialInput(
  body: Record<string, unknown>,
  now: Date,
  opts?: { isAdmin?: boolean }
): ParseResult<UpdateTrialInput> {
  const out: UpdateTrialInput = {};
  if (body.scheduledAt !== undefined) {
    const sched = parseScheduledAt(body.scheduledAt, now, {
      isAdmin: opts?.isAdmin,
      allowPast: body.allowPast === true,
    });
    if (!sched.ok) return sched;
    out.scheduledAt = sched.data;
  }
  if (body.groupId !== undefined) out.groupId = cleanId(body.groupId);
  if (body.teacherId !== undefined) out.teacherId = cleanId(body.teacherId);
  if (body.branchId !== undefined) out.branchId = cleanId(body.branchId);
  if (body.courseName !== undefined) out.courseName = clean(body.courseName, 120);
  if (body.responsibleId !== undefined) out.responsibleId = cleanId(body.responsibleId);
  if (body.resultNote !== undefined || body.note !== undefined) {
    out.resultNote = clean(body.resultNote ?? body.note, 500);
  }
  const fu = parseTrialFollowUp(body, now);
  if (!fu.ok) return fu;
  if (fu.data.followUpAt !== undefined) out.followUpAt = fu.data.followUpAt;
  if (fu.data.followUpNote !== undefined) out.followUpNote = fu.data.followUpNote;
  return { ok: true, data: out };
}

export interface TrialResultInput {
  status: 'ATTENDED' | 'ABSENT';
  resultNote?: string | null;
  followUpAt?: Date | null;
  followUpNote?: string | null;
}

export function parseTrialResultInput(body: Record<string, unknown>, now: Date): ParseResult<TrialResultInput> {
  const st = String(body.status ?? '');
  if (st !== 'ATTENDED' && st !== 'ABSENT') {
    return { ok: false, error: 'Davomat natijasini tanlang (Qatnashdi yoki Kelmadi)' };
  }
  const fu = parseTrialFollowUp(body, now);
  if (!fu.ok) return fu;
  const out: TrialResultInput = { status: st };
  if (body.resultNote !== undefined || body.note !== undefined) {
    out.resultNote = clean(body.resultNote ?? body.note, 500);
  }
  if (fu.data.followUpAt !== undefined) out.followUpAt = fu.data.followUpAt;
  if (fu.data.followUpNote !== undefined) out.followUpNote = fu.data.followUpNote;
  return { ok: true, data: out };
}

export function parseRejectTrialInput(
  body: Record<string, unknown>
): ParseResult<{ lostReasonId: string | null; lostNote: string | null }> {
  const lostReasonId = cleanId(body.lostReasonId);
  const lostNote = clean(body.lostNote, 300);
  if (!lostReasonId && !lostNote) {
    return { ok: false, error: 'Rad etish sababini tanlang yoki izoh yozing' };
  }
  return { ok: true, data: { lostReasonId, lostNote } };
}

// ---------------------------------------------------------------------------
// Ogohlantirishlar (Phase 4 guruh sig'imi va jadval to'qnashuvi mantig'i asosida)
// ---------------------------------------------------------------------------

export interface WarningGroupContext {
  id: string;
  name: string;
  isActive: boolean;
  academicStatus: string;
  capacity: number | null;
  memberCount: number;
  /** Shu kuni shu guruhga yozilgan boshqa faol (SCHEDULED) sinovlar soni */
  otherTrialsOnDay: number;
}

export interface WarningOccurrence {
  groupId: string;
  groupName: string;
  teacherId: string;
  assistantTeacherId?: string | null;
  roomId: string | null;
  start: string;
  end: string;
  status: string;
  holidayName?: string;
}

export interface WarningConflict {
  type: 'teacher' | 'room' | 'group' | 'student';
  date: string;
  a: { groupId: string; groupName: string; start: string; end: string };
  b: { groupId: string; groupName: string; start: string; end: string };
}

/**
 * Sinov darsi uchun to'xtatmaydigan (ogohlantirish darajasidagi) tekshiruvlar:
 * guruh holati, sig'im (`occupancy`), shu kundagi dars/bayram va o'qituvchi/xona bandligi.
 */
export function buildTrialWarnings(params: {
  scheduledAt: Date;
  group?: WarningGroupContext | null;
  teacherId: string | null;
  occurrencesOnDay: readonly WarningOccurrence[];
  conflictsOnDay: readonly WarningConflict[];
  otherTeacherTrialsOnDay?: readonly { id: string; leadName: string; scheduledAt: Date | string }[];
}): string[] {
  const warnings: string[] = [];
  const ymd = tashkentYmd(params.scheduledAt);
  const start = tashkentTime(params.scheduledAt);
  let end = addMinutesHhmm(start, 60);

  if (params.group) {
    const g = params.group;
    if (!g.isActive || g.academicStatus === 'GRADUATED') {
      warnings.push(`"${g.name}" guruhi faol emas yoki yakunlangan`);
    }
    const occ = occupancy(g.memberCount, g.capacity);
    if (occ.full) {
      warnings.push(`"${g.name}" guruhi to'lgan (${g.memberCount}/${g.capacity})`);
    } else if (g.capacity !== null && g.memberCount + g.otherTrialsOnDay + 1 > g.capacity) {
      warnings.push(
        `"${g.name}" guruhida sinov o'quvchilari bilan sig'im to'ladi (${g.memberCount} o'quvchi + ${g.otherTrialsOnDay + 1} sinov / ${g.capacity})`
      );
    }

    const groupOccs = params.occurrencesOnDay.filter((o) => o.groupId === g.id);
    const isInactiveOcc = (st: string) => st === 'CANCELLED' || st === 'HOLIDAY' || st === 'MOVED' || st === 'MOVED_OUT';
    const activeGroupOccs = groupOccs.filter((o) => !isInactiveOcc(o.status));
    if (activeGroupOccs.length > 0) {
      const match = activeGroupOccs.find((o) => timesOverlap(start, end, o.start, o.end)) ?? activeGroupOccs[0];
      end = match.end > start ? match.end : end;
      if (!activeGroupOccs.some((o) => start >= o.start && start < o.end)) {
        const times = activeGroupOccs.map((o) => `${o.start}–${o.end}`).join(', ');
        warnings.push(`"${g.name}" guruhining ${ymd} kundagi dars vaqti: ${times}`);
      }
    } else if (groupOccs.some((o) => o.status === 'HOLIDAY')) {
      const hol = groupOccs.find((o) => o.status === 'HOLIDAY');
      warnings.push(`${ymd} kuni bayram (${hol?.holidayName ?? 'dam olish'}): "${g.name}" guruhida dars yo'q`);
    } else if (groupOccs.some((o) => o.status === 'CANCELLED' || o.status === 'MOVED' || o.status === 'MOVED_OUT')) {
      warnings.push(`${ymd} kuni "${g.name}" guruhidagi dars bekor qilingan yoki ko'chirilgan`);
    }

    for (const c of params.conflictsOnDay) {
      if (c.type !== 'teacher' && c.type !== 'room') continue;
      if (c.a.groupId !== g.id && c.b.groupId !== g.id) continue;
      const other = c.a.groupId === g.id ? c.b : c.a;
      const label = c.type === 'teacher' ? "O'qituvchi" : 'Xona';
      warnings.push(`${label} ${other.start}–${other.end} da "${other.groupName}" guruhi bilan to'qnashadi`);
    }
  }

  if (params.teacherId) {
    for (const o of params.occurrencesOnDay) {
      if (o.status === 'CANCELLED' || o.status === 'HOLIDAY' || o.status === 'MOVED' || o.status === 'MOVED_OUT') continue;
      if (params.group && o.groupId === params.group.id) continue;
      if (o.teacherId !== params.teacherId && o.assistantTeacherId !== params.teacherId) continue;
      if (timesOverlap(start, end, o.start, o.end)) {
        warnings.push(`O'qituvchi shu vaqtda "${o.groupName}" (${o.start}–${o.end}) darsida band`);
      }
    }
    for (const t of params.otherTeacherTrialsOnDay ?? []) {
      const tStart = tashkentTime(t.scheduledAt);
      const tEnd = addMinutesHhmm(tStart, 60);
      if (timesOverlap(start, end, tStart, tEnd)) {
        warnings.push(`O'qituvchida ${tStart} da boshqa sinov darsi bor (${t.leadName})`);
      }
    }
  }

  return [...new Set(warnings)];
}

/**
 * Bir lidda bir nechta sinov bo'lganda `Lead.trialAt` va `Lead.trialGroupId` bilan sinxron qoladigan
 * asosiy sinovni tanlaydi: avval eng yaqin/oxirgi `SCHEDULED`, bo'lmasa oxirgi `ATTENDED`/`ABSENT`,
 * faqat `CANCELLED` qolgan bo'lsa `null`.
 */
export function pickPrimaryTrialForLead<
  T extends { id: string; status: string; scheduledAt: Date | string; groupId: string | null }
>(trials: readonly T[]): T | null {
  const scheduled = trials
    .filter((t) => t.status === 'SCHEDULED')
    .sort((a, b) => toMs(b.scheduledAt) - toMs(a.scheduledAt));
  if (scheduled.length > 0) return scheduled[0];
  const finished = trials
    .filter((t) => t.status === 'ATTENDED' || t.status === 'ABSENT')
    .sort((a, b) => toMs(b.scheduledAt) - toMs(a.scheduledAt));
  return finished[0] ?? null;
}
