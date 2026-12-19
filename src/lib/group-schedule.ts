/**
 * Guruh jadvali (sof mantiq, DB'siz): har bir hafta kuni uchun alohida vaqt, yakshanba, guruh boshlanish va tugash
 * sanalari, bayramlar, bekor qilingan / ko'chirilgan / qo'shimcha / qoplash darslari, o'rinbosar o'qituvchi va
 * o'qituvchi, xona, o'quvchi to'qnashuvlarini aniqlash. Testlar: group-schedule.test.ts.
 *
 * Orqaga moslik: `Group.daysOfWeek` ("Du-Chor-Ju"), `startTime`, `endTime` ustunlari saqlanadi va jadvaldan
 * hosil qilinadi (`summarizeSchedule`): hisob-kitob (`billing`), Telegram bot va AI eski ustunlarni o'qishda davom etadi.
 * Kunlar ISO raqamlari: 1 = dushanba ... 7 = yakshanba (`schedule.ts` `parseDays` bilan bir xil).
 */
import { parseDays } from './schedule.ts';

export type Parsed<T> = { ok: true; data: T } | { ok: false; error: string };

export interface DaySlot {
  start: string;
  end: string;
}
/** Kalit: hafta kuni raqami (1..7) */
export type WeeklySchedule = Record<number, DaySlot>;

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export const WEEKDAY_TOKENS: Record<number, string> = { 1: 'Du', 2: 'Se', 3: 'Chor', 4: 'Pay', 5: 'Ju', 6: 'Sha', 7: 'Ya' };
export const WEEKDAY_NAMES: Record<number, string> = {
  1: 'Dushanba',
  2: 'Seshanba',
  3: 'Chorshanba',
  4: 'Payshanba',
  5: 'Juma',
  6: 'Shanba',
  7: 'Yakshanba',
};

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

export const isTime = (v: unknown): v is string => typeof v === 'string' && TIME_RE.test(v);

export function isYmd(v: unknown): v is string {
  if (typeof v !== 'string' || !YMD_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

// ---------------------------------------------------------------------------
// Sana yordamchilari (UTC bo'yicha, vaqt mintaqasiz: faqat YYYY-MM-DD)
// ---------------------------------------------------------------------------

export const addDays = (ymd: string, n: number): string =>
  new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** ISO hafta kuni: 1 = dushanba ... 7 = yakshanba */
export function weekdayOf(ymd: string): number {
  const d = new Date(`${ymd}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

export function eachDate(from: string, to: string, maxDays = 400): string[] {
  const out: string[] = [];
  for (let d = from, i = 0; d <= to && i < maxDays; d = addDays(d, 1), i++) out.push(d);
  return out;
}

export const weekStart = (ymd: string): string => addDays(ymd, 1 - weekdayOf(ymd));

export function monthBounds(ymd: string): { from: string; to: string } {
  const from = `${ymd.slice(0, 7)}-01`;
  const next = new Date(Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)), 1));
  return { from, to: addDays(next.toISOString().slice(0, 10), -1) };
}

export type CalendarView = 'day' | 'week' | 'month';

/** Ko'rinish uchun sana oralig'i. Oylik ko'rinish to'liq haftalarni (dushanbadan yakshanbagacha) qamraydi. */
export function viewRange(view: CalendarView, ymd: string): { from: string; to: string } {
  if (view === 'day') return { from: ymd, to: ymd };
  if (view === 'week') {
    const from = weekStart(ymd);
    return { from, to: addDays(from, 6) };
  }
  const m = monthBounds(ymd);
  return { from: weekStart(m.from), to: addDays(weekStart(m.to), 6) };
}

// ---------------------------------------------------------------------------
// Jadvalni o'qish va tekshirish
// ---------------------------------------------------------------------------

/**
 * Foydalanuvchi yuborgan jadvalni tekshiradi: `{ "1": {start, end}, ... }`. Kamida bitta kun, har kunda
 * boshlanish < tugash. Kalitlar 1..7 dan tashqarida bo'lsa xato.
 */
export function parseWeeklySchedule(input: unknown): Parsed<WeeklySchedule> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Dars jadvalini kiriting' };
  }
  const out: WeeklySchedule = {};
  for (const [key, raw] of Object.entries(input as Record<string, unknown>)) {
    const day = Number(key);
    if (!Number.isInteger(day) || day < 1 || day > 7) return { ok: false, error: "Hafta kuni noto'g'ri" };
    if (!raw || typeof raw !== 'object') return { ok: false, error: `${WEEKDAY_NAMES[day]}: vaqtni kiriting` };
    const { start, end } = raw as Record<string, unknown>;
    if (!isTime(start) || !isTime(end)) return { ok: false, error: `${WEEKDAY_NAMES[day]}: vaqtni SS:DD ko'rinishida kiriting` };
    if (start >= end) return { ok: false, error: `${WEEKDAY_NAMES[day]}: boshlanish vaqti tugashdan oldin bo'lsin` };
    out[day] = { start, end };
  }
  if (Object.keys(out).length === 0) return { ok: false, error: 'Kamida bitta dars kunini tanlang' };
  return { ok: true, data: out };
}

/** Eski ko'rinishdagi (kunlar matni + bitta vaqt) jadvalni hafta jadvaliga aylantiradi */
export function scheduleFromLegacy(daysOfWeek: string, startTime: string, endTime: string): WeeklySchedule {
  const out: WeeklySchedule = {};
  for (const d of parseDays(daysOfWeek)) out[d] = { start: startTime, end: endTime };
  return out;
}

/** Guruhning amaldagi jadvali: `scheduleJson` bo'lsa shu, bo'lmasa eski ustunlardan */
export function effectiveSchedule(group: {
  scheduleJson?: unknown;
  daysOfWeek: string;
  startTime: string;
  endTime: string;
}): WeeklySchedule {
  if (group.scheduleJson) {
    const r = parseWeeklySchedule(group.scheduleJson);
    if (r.ok) return r.data;
  }
  return scheduleFromLegacy(group.daysOfWeek, group.startTime, group.endTime);
}

export const scheduleDays = (s: WeeklySchedule): number[] =>
  Object.keys(s)
    .map(Number)
    .sort((a, b) => a - b);

/** Eski ustunlar uchun xulosa: kunlar matni ("Du-Chor-Ju"), eng erta boshlanish va eng kech tugash */
export function summarizeSchedule(s: WeeklySchedule): { daysOfWeek: string; startTime: string; endTime: string } {
  const days = scheduleDays(s);
  const slots = days.map((d) => s[d]);
  return {
    daysOfWeek: days.map((d) => WEEKDAY_TOKENS[d]).join('-'),
    startTime: slots.reduce((m, x) => (x.start < m ? x.start : m), slots[0]?.start ?? '00:00'),
    endTime: slots.reduce((m, x) => (x.end > m ? x.end : m), slots[0]?.end ?? '00:00'),
  };
}

/** O'qishga qulay ko'rinish: bir xil vaqtli kunlar birlashtiriladi — "Du-Chor 09:00–11:00, Ju 10:00–12:00" */
export function formatSchedule(s: WeeklySchedule): string {
  const groups = new Map<string, number[]>();
  for (const d of scheduleDays(s)) {
    const key = `${s[d].start}–${s[d].end}`;
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  return [...groups.entries()].map(([time, days]) => `${days.map((d) => WEEKDAY_TOKENS[d]).join('-')} ${time}`).join(', ');
}

export const sameSchedule = (a: WeeklySchedule, b: WeeklySchedule): boolean => {
  const da = scheduleDays(a);
  const db = scheduleDays(b);
  return da.length === db.length && da.every((d, i) => d === db[i] && a[d].start === b[d].start && a[d].end === b[d].end);
};

// ---------------------------------------------------------------------------
// Guruh sanalari, to'lganlik, holat
// ---------------------------------------------------------------------------

export const GROUP_STATUSES = ['PLANNED', 'ACTIVE', 'GRADUATED'] as const;
export type GroupStatusValue = (typeof GROUP_STATUSES)[number];
export const GROUP_STATUS_LABELS: Record<GroupStatusValue, string> = {
  PLANNED: 'Rejalashtirilgan',
  ACTIVE: 'Davom etmoqda',
  GRADUATED: 'Yakunlangan',
};

/** Guruhning boshlanish/tugash sanalari: ikkalasi ixtiyoriy, tugash boshlanishdan oldin bo'lmasin */
export function parseGroupDates(
  startDate: unknown,
  endDate: unknown
): Parsed<{ startDate: string | null; endDate: string | null }> {
  const norm = (v: unknown): string | null | 'bad' => (v === undefined || v === null || v === '' ? null : isYmd(v) ? v : 'bad');
  const s = norm(startDate);
  const e = norm(endDate);
  if (s === 'bad' || e === 'bad') return { ok: false, error: "Sanani to'g'ri kiriting" };
  if (s && e && e < s) return { ok: false, error: "Tugash sanasi boshlanish sanasidan oldin bo'lmasin" };
  return { ok: true, data: { startDate: s, endDate: e } };
}

export const MAX_CAPACITY = 500;

/** Sig'im: bo'sh yoki 1..500 butun son */
export function parseCapacity(v: unknown): Parsed<number | null> {
  if (v === undefined || v === null || v === '') return { ok: true, data: null };
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  if (!Number.isInteger(n) || n < 1 || n > MAX_CAPACITY) {
    return { ok: false, error: `Sig'im 1 dan ${MAX_CAPACITY} gacha butun son bo'lsin` };
  }
  return { ok: true, data: n };
}

export interface Occupancy {
  count: number;
  capacity: number | null;
  /** 0..100; sig'im belgilanmagan bo'lsa null */
  percent: number | null;
  free: number | null;
  full: boolean;
}

export function occupancy(count: number, capacity: number | null | undefined): Occupancy {
  if (!capacity || capacity < 1) return { count, capacity: null, percent: null, free: null, full: false };
  return {
    count,
    capacity,
    percent: Math.min(100, Math.round((count / capacity) * 100)),
    free: Math.max(0, capacity - count),
    full: count >= capacity,
  };
}

/** Guruh shu sanada dars o'tishi mumkin oraliqdami (boshlanish/tugash sanalari ixtiyoriy) */
export function dateInRange(date: string, startDate: string | null | undefined, endDate: string | null | undefined): boolean {
  return (!startDate || date >= startDate) && (!endDate || date <= endDate);
}

/** Ikki guruhning faoliyat sanalari kesishadimi (kesishmasa hech qachon to'qnashmaydi) */
export function dateRangesOverlap(
  a: { startDate: string | null; endDate: string | null },
  b: { startDate: string | null; endDate: string | null }
): boolean {
  const aEndsBeforeBStarts = a.endDate && b.startDate && a.endDate < b.startDate;
  const bEndsBeforeAStarts = b.endDate && a.startDate && b.endDate < a.startDate;
  return !aEndsBeforeBStarts && !bEndsBeforeAStarts;
}

// ---------------------------------------------------------------------------
// Darslar (occurrence): oddiy jadval + istisnolar + bayramlar
// ---------------------------------------------------------------------------

export const EXCEPTION_TYPES = ['CANCELLED', 'RESCHEDULED', 'EXTRA', 'MAKEUP', 'REPLACEMENT'] as const;
export type ExceptionType = (typeof EXCEPTION_TYPES)[number];
export const EXCEPTION_LABELS: Record<ExceptionType, string> = {
  CANCELLED: 'Bekor qilingan dars',
  RESCHEDULED: "Ko'chirilgan dars",
  EXTRA: "Qo'shimcha dars",
  MAKEUP: 'Qoplash darsi',
  REPLACEMENT: "O'rinbosar o'qituvchi",
};

export interface LessonExceptionLike {
  id: string;
  groupId: string;
  /** Asl dars sanasi (CANCELLED, RESCHEDULED, REPLACEMENT) yoki qo'shimcha/qoplash darsi sanasi */
  date: string;
  type: ExceptionType;
  /** RESCHEDULED: yangi sana */
  newDate?: string | null;
  start?: string | null;
  end?: string | null;
  roomId?: string | null;
  /** REPLACEMENT: o'rinbosar; EXTRA/MAKEUP: dars o'qituvchisi (bo'sh bo'lsa guruh o'qituvchisi) */
  teacherId?: string | null;
  reason?: string | null;
}

export interface HolidayLike {
  date: string;
  name: string;
  /** null = butun markaz */
  branchId?: string | null;
}

export interface ScheduleGroup {
  id: string;
  name: string;
  branchId: string;
  teacherId: string;
  assistantTeacherId?: string | null;
  roomId: string | null;
  schedule: WeeklySchedule;
  startDate?: string | null;
  endDate?: string | null;
  isActive: boolean;
}

export type OccurrenceStatus = 'SCHEDULED' | 'CANCELLED' | 'HOLIDAY' | 'MOVED';
export type OccurrenceKind = 'REGULAR' | 'RESCHEDULED' | 'EXTRA' | 'MAKEUP';

export interface Occurrence {
  groupId: string;
  groupName: string;
  branchId: string;
  date: string;
  start: string;
  end: string;
  teacherId: string;
  assistantTeacherId: string | null;
  roomId: string | null;
  kind: OccurrenceKind;
  status: OccurrenceStatus;
  /** O'rinbosar o'qituvchi belgilangan bo'lsa true (`teacherId` allaqachon o'rinbosar) */
  replaced: boolean;
  exceptionId: string | null;
  note: string | null;
}

export const overlapsTime = (a: DaySlot, b: DaySlot): boolean => a.start < b.end && b.start < a.end;

/**
 * Guruhning [from, to] oralig'idagi barcha darslari. Bekor qilingan, bayramga to'g'ri kelgan va boshqa kunga
 * ko'chirilgan darslar ham qaytariladi (taqvimda ko'rsatish uchun), lekin `status !== 'SCHEDULED'` bo'lgani uchun
 * to'qnashuv hisobiga kirmaydi. Faol bo'lmagan guruh dars bermaydi.
 */
export function expandGroup(
  group: ScheduleGroup,
  from: string,
  to: string,
  exceptions: readonly LessonExceptionLike[] = [],
  holidays: readonly HolidayLike[] = []
): Occurrence[] {
  if (!group.isActive) return [];
  const mine = exceptions.filter((e) => e.groupId === group.id);
  const holidayOn = (date: string) => holidays.find((h) => h.date === date && (!h.branchId || h.branchId === group.branchId));
  const base = (date: string, slot: DaySlot): Occurrence => ({
    groupId: group.id,
    groupName: group.name,
    branchId: group.branchId,
    date,
    start: slot.start,
    end: slot.end,
    teacherId: group.teacherId,
    assistantTeacherId: group.assistantTeacherId ?? null,
    roomId: group.roomId,
    kind: 'REGULAR',
    status: 'SCHEDULED',
    replaced: false,
    exceptionId: null,
    note: null,
  });

  const out: Occurrence[] = [];

  // 1) Oddiy jadval bo'yicha darslar
  for (const date of eachDate(from, to)) {
    const slot = group.schedule[weekdayOf(date)];
    if (!slot || !dateInRange(date, group.startDate, group.endDate)) continue;
    const occ = base(date, slot);
    const exOnDate = mine.filter((e) => e.date === date);
    const holiday = holidayOn(date);
    const cancelled = exOnDate.find((e) => e.type === 'CANCELLED');
    const moved = exOnDate.find((e) => e.type === 'RESCHEDULED');
    const replacement = exOnDate.find((e) => e.type === 'REPLACEMENT');
    if (cancelled) {
      occ.status = 'CANCELLED';
      occ.exceptionId = cancelled.id;
      occ.note = cancelled.reason ?? null;
    } else if (moved) {
      occ.status = 'MOVED';
      occ.exceptionId = moved.id;
      occ.note = moved.reason ?? null;
    } else if (holiday) {
      occ.status = 'HOLIDAY';
      occ.note = holiday.name;
    }
    if (replacement && replacement.teacherId) {
      occ.teacherId = replacement.teacherId;
      occ.replaced = true;
      occ.exceptionId = occ.exceptionId ?? replacement.id;
      occ.note = occ.note ?? replacement.reason ?? null;
    }
    out.push(occ);
  }

  // 2) Boshqa kunga ko'chirilgan darslar (yangi sana oraliqda bo'lsa) va qo'shimcha / qoplash darslari
  for (const e of mine) {
    if (e.type === 'RESCHEDULED' && e.newDate && e.newDate >= from && e.newDate <= to) {
      const orig = group.schedule[weekdayOf(e.date)];
      const slot: DaySlot = { start: e.start ?? orig?.start ?? '00:00', end: e.end ?? orig?.end ?? '00:00' };
      out.push({
        ...base(e.newDate, slot),
        kind: 'RESCHEDULED',
        roomId: e.roomId ?? group.roomId,
        teacherId: e.teacherId ?? group.teacherId,
        replaced: !!e.teacherId && e.teacherId !== group.teacherId,
        exceptionId: e.id,
        note: e.reason ?? null,
      });
    }
    if ((e.type === 'EXTRA' || e.type === 'MAKEUP') && e.date >= from && e.date <= to && e.start && e.end) {
      out.push({
        ...base(e.date, { start: e.start, end: e.end }),
        kind: e.type,
        roomId: e.roomId ?? group.roomId,
        teacherId: e.teacherId ?? group.teacherId,
        replaced: !!e.teacherId && e.teacherId !== group.teacherId,
        exceptionId: e.id,
        note: e.reason ?? null,
      });
    }
  }

  return out.sort((a, b) => (a.date === b.date ? a.start.localeCompare(b.start) : a.date.localeCompare(b.date)));
}

export const isActiveOccurrence = (o: Occurrence): boolean => o.status === 'SCHEDULED';

// ---------------------------------------------------------------------------
// To'qnashuvlar
// ---------------------------------------------------------------------------

export type ConflictType = 'teacher' | 'room' | 'group' | 'student';

export interface Conflict {
  type: ConflictType;
  date: string;
  /** O'qituvchi, xona, guruh yoki o'quvchi ID'si */
  subjectId: string;
  a: Occurrence;
  b: Occurrence;
}

/**
 * Bir vaqtda ikki joyda bo'lish: bir kunda kesishuvchi vaqtli faol darslar o'rtasida o'qituvchi, xona va (bir xil
 * guruhning o'zi) to'qnashuvi. Yordamchi o'qituvchi hisobga olinmaydi (u kuzatuvchi). O'rinbosar o'qituvchi
 * `teacherId` ga allaqachon qo'yilgan.
 */
export function findConflicts(occurrences: readonly Occurrence[]): Conflict[] {
  const active = occurrences.filter(isActiveOccurrence);
  const byDate = new Map<string, Occurrence[]>();
  for (const o of active) byDate.set(o.date, [...(byDate.get(o.date) ?? []), o]);
  const out: Conflict[] = [];
  for (const [date, list] of byDate) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (!overlapsTime(a, b)) continue;
        if (a.groupId === b.groupId) out.push({ type: 'group', date, subjectId: a.groupId, a, b });
        if (a.teacherId === b.teacherId) out.push({ type: 'teacher', date, subjectId: a.teacherId, a, b });
        if (a.roomId && a.roomId === b.roomId) out.push({ type: 'room', date, subjectId: a.roomId, a, b });
      }
    }
  }
  return out;
}

/**
 * O'quvchi to'qnashuvi: bitta o'quvchi ikki xil guruhning bir vaqtdagi faol darslarida.
 * `members`: guruh ID'si -> o'quvchilar ID'lari.
 */
export function findStudentConflicts(
  occurrences: readonly Occurrence[],
  members: ReadonlyMap<string, readonly string[]>
): Conflict[] {
  const active = occurrences.filter(isActiveOccurrence);
  const out: Conflict[] = [];
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      if (a.date !== b.date || a.groupId === b.groupId || !overlapsTime(a, b)) continue;
      const inB = new Set(members.get(b.groupId) ?? []);
      for (const s of members.get(a.groupId) ?? []) {
        if (inB.has(s)) out.push({ type: 'student', date: a.date, subjectId: s, a, b });
      }
    }
  }
  return out;
}

export interface WeeklyClash {
  day: number;
  a: DaySlot;
  b: DaySlot;
}

/** Ikki haftalik jadvalning kesishuvchi kunlari (har bir kun alohida vaqt bilan) */
export function weeklyClashes(a: WeeklySchedule, b: WeeklySchedule): WeeklyClash[] {
  const out: WeeklyClash[] = [];
  for (const d of scheduleDays(a)) {
    if (b[d] && overlapsTime(a[d], b[d])) out.push({ day: d, a: a[d], b: b[d] });
  }
  return out;
}

export interface CandidateGroup {
  teacherId: string;
  roomId: string | null;
  schedule: WeeklySchedule;
  startDate: string | null;
  endDate: string | null;
}

export interface ExistingGroup extends CandidateGroup {
  id: string;
  name: string;
  isActive: boolean;
}

export interface ScheduleProblem {
  type: 'teacher' | 'room';
  groupId: string;
  groupName: string;
  day: number;
  existing: DaySlot;
  candidate: DaySlot;
}

/**
 * Yangi yoki o'zgartirilayotgan guruh jadvalini boshqa faol guruhlar bilan solishtiradi (haftalik andoza va
 * faoliyat sanalari bo'yicha): o'qituvchi yoki xona shu kun va vaqtda band bo'lsa muammo qaytariladi.
 * Bayram va bir martalik o'zgarishlar bu yerda hisobga olinmaydi (ular andozani buzmaydi).
 */
export function findScheduleProblems(candidate: CandidateGroup, others: readonly ExistingGroup[]): ScheduleProblem[] {
  const out: ScheduleProblem[] = [];
  for (const g of others) {
    if (!g.isActive || !dateRangesOverlap(candidate, g)) continue;
    const sameTeacher = g.teacherId === candidate.teacherId;
    const sameRoom = !!candidate.roomId && g.roomId === candidate.roomId;
    if (!sameTeacher && !sameRoom) continue;
    for (const c of weeklyClashes(candidate.schedule, g.schedule)) {
      if (sameTeacher) out.push({ type: 'teacher', groupId: g.id, groupName: g.name, day: c.day, existing: c.b, candidate: c.a });
      if (sameRoom) out.push({ type: 'room', groupId: g.id, groupName: g.name, day: c.day, existing: c.b, candidate: c.a });
    }
  }
  return out;
}

/** Foydalanuvchiga ko'rsatiladigan bitta qator */
export function describeProblem(p: ScheduleProblem): string {
  const who = p.type === 'teacher' ? "O'qituvchi" : 'Xona';
  return `${who} ${WEEKDAY_NAMES[p.day].toLowerCase()} kuni ${p.existing.start}–${p.existing.end} da "${p.groupName}" guruhi bilan band`;
}

// ---------------------------------------------------------------------------
// Istisno (bir martalik o'zgarish) kiritishini tekshirish
// ---------------------------------------------------------------------------

export interface ExceptionInput {
  type: ExceptionType;
  date: string;
  newDate: string | null;
  start: string | null;
  end: string | null;
  roomId: string | null;
  teacherId: string | null;
  reason: string | null;
}

export const MAX_REASON = 200;

/**
 * Bir martalik o'zgarish. Bekor qilish / ko'chirish / o'rinbosar uchun `date` — guruhning haqiqiy dars kuni;
 * ko'chirish `newDate`, qo'shimcha va qoplash darsi `start` + `end` talab qiladi; o'rinbosar `teacherId` talab qiladi.
 */
export function parseExceptionInput(body: Record<string, unknown>, schedule: WeeklySchedule): Parsed<ExceptionInput> {
  const type = body.type;
  if (typeof type !== 'string' || !(EXCEPTION_TYPES as readonly string[]).includes(type)) {
    return { ok: false, error: "O'zgarish turini tanlang" };
  }
  const t = type as ExceptionType;
  if (!isYmd(body.date)) return { ok: false, error: 'Sanani kiriting' };
  const date = body.date;
  const text = (v: unknown, max: number): string | null => {
    if (v === undefined || v === null) return null;
    const s = String(v).replace(/\s+/g, ' ').trim();
    return s ? s.slice(0, max) : null;
  };
  const id = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const out: ExceptionInput = {
    type: t,
    date,
    newDate: null,
    start: null,
    end: null,
    roomId: id(body.roomId),
    teacherId: id(body.teacherId),
    reason: text(body.reason, MAX_REASON),
  };

  if (t === 'CANCELLED' || t === 'RESCHEDULED' || t === 'REPLACEMENT') {
    if (!schedule[weekdayOf(date)]) return { ok: false, error: `${date} kuni guruhda dars yo'q` };
  }
  if (t === 'RESCHEDULED') {
    if (!isYmd(body.newDate)) return { ok: false, error: 'Yangi sanani kiriting' };
    if (body.newDate === date) return { ok: false, error: 'Yangi sana asl sanadan farq qilsin' };
    out.newDate = body.newDate;
  }
  if (t === 'RESCHEDULED' || t === 'EXTRA' || t === 'MAKEUP') {
    const hasTimes = body.start !== undefined && body.start !== null && body.start !== '';
    if (hasTimes || t !== 'RESCHEDULED') {
      if (!isTime(body.start) || !isTime(body.end)) return { ok: false, error: "Dars vaqtini SS:DD ko'rinishida kiriting" };
      if (body.start >= body.end) return { ok: false, error: "Boshlanish vaqti tugashdan oldin bo'lsin" };
      out.start = body.start;
      out.end = body.end;
    }
  }
  if (t === 'REPLACEMENT' && !out.teacherId) return { ok: false, error: "O'rinbosar o'qituvchini tanlang" };
  if (t === 'CANCELLED') {
    out.roomId = null;
    out.teacherId = null;
  }
  return { ok: true, data: out };
}

// ---------------------------------------------------------------------------
// Bayramlar
// ---------------------------------------------------------------------------

export const MAX_HOLIDAY_NAME = 80;

export function parseHolidayInput(body: Record<string, unknown>): Parsed<{ date: string; name: string }> {
  if (!isYmd(body.date)) return { ok: false, error: 'Sanani kiriting' };
  const name = typeof body.name === 'string' ? body.name.replace(/\s+/g, ' ').trim() : '';
  if (name.length < 2) return { ok: false, error: 'Bayram nomini kiriting' };
  return { ok: true, data: { date: body.date, name: name.slice(0, MAX_HOLIDAY_NAME) } };
}
