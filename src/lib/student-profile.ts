/**
 * O'quvchi profili: sof (DB'siz) qoidalar. Holat o'tishlari, profil maydonlarini tekshirish,
 * teglar, ota-ona kontaktlari va izohlar. Testlar: student-profile.test.ts.
 * Import yo'llari `.ts` bilan yoziladi (node --test shu fayllarni to'g'ridan-to'g'ri ishga tushiradi).
 *
 * MUHIM: o'quvchining akademik holati (`StudentStatus`) hisob faolligidan (`User.isActive`)
 * MUSTAQIL. Bu yerdagi qoidalar faqat akademik holatga tegishli; kirish huquqini `isActive` boshqaradi.
 */
import { isYmd } from './billing.ts';
import { normalizeOptionalUzPhone } from './phone.ts';

export type Parsed<T> = { ok: true; data: T } | { ok: false; error: string };

/**
 * Kalendarda mavjud sana ("YYYY-MM-DD"). `isYmd` faqat shaklni tekshiradi va "2026-02-30" kabi sanani
 * o'tkazib yuboradi (JS uni 2-martga suradi): foydalanuvchi kiritgan sanalar uchun bu qat'iy tekshiruv ishlatiladi.
 */
export function isCalendarYmd(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

// ---------------------------------------------------------------------------
// Akademik holat
// ---------------------------------------------------------------------------

export const STUDENT_STATUSES = ['ACTIVE', 'TRIAL', 'GRADUATED', 'ARCHIVED'] as const;
export type StudentStatusValue = (typeof STUDENT_STATUSES)[number];

export const STUDENT_STATUS_LABELS: Record<StudentStatusValue, string> = {
  ACTIVE: "O'qiyapti",
  TRIAL: 'Sinov davrida',
  GRADUATED: 'Bitirgan',
  ARCHIVED: 'Arxivda',
};

export const isStudentStatus = (v: unknown): v is StudentStatusValue =>
  typeof v === 'string' && (STUDENT_STATUSES as readonly string[]).includes(v);

/** Qaysi holatdan qaysi holatga o'tish mumkin */
const TRANSITIONS: Record<StudentStatusValue, readonly StudentStatusValue[]> = {
  ACTIVE: ['TRIAL', 'GRADUATED', 'ARCHIVED'],
  TRIAL: ['ACTIVE', 'ARCHIVED'],
  GRADUATED: ['ACTIVE', 'ARCHIVED'],
  ARCHIVED: ['ACTIVE'],
};

export const allowedNextStatuses = (from: StudentStatusValue): readonly StudentStatusValue[] =>
  TRANSITIONS[from] ?? [];

/** Shu holatga o'tishdan oldin o'quvchi barcha guruhlardan chiqarilgan bo'lishi kerak */
export const requiresNoGroups = (to: StudentStatusValue): boolean => to === 'GRADUATED' || to === 'ARCHIVED';

export const MIN_REASON_LEN = 3;
export const MAX_REASON_LEN = 300;

export type StatusChangeCheck =
  | { ok: true; to: StudentStatusValue; reason: string | null; leaveGroups: boolean }
  | { ok: false; error: string; status: 400 | 409; code?: 'HAS_GROUPS' | 'REASON_REQUIRED' | 'BAD_TRANSITION' };

export function checkStatusChange(input: {
  from: StudentStatusValue;
  to: unknown;
  reason?: unknown;
  /** Hozir a'zo bo'lgan faol guruhlar soni */
  activeGroupCount: number;
  /** true: guruhlardan avtomatik chiqariladi */
  leaveGroups?: boolean;
}): StatusChangeCheck {
  const { from } = input;
  if (!isStudentStatus(input.to)) {
    return { ok: false, error: "O'quvchi holati noto'g'ri", status: 400 };
  }
  const to = input.to;
  if (to === from) {
    return { ok: false, error: `O'quvchi allaqachon "${STUDENT_STATUS_LABELS[to]}" holatida`, status: 400 };
  }
  if (!allowedNextStatuses(from).includes(to)) {
    return {
      ok: false,
      error: `"${STUDENT_STATUS_LABELS[from]}" holatidan "${STUDENT_STATUS_LABELS[to]}" holatiga o'tkazib bo'lmaydi`,
      status: 409,
      code: 'BAD_TRANSITION',
    };
  }

  const rawReason = input.reason === undefined || input.reason === null ? '' : String(input.reason);
  const reason = rawReason.replace(/\s+/g, ' ').trim();
  if (reason.length > MAX_REASON_LEN) {
    return { ok: false, error: `Sabab ${MAX_REASON_LEN} belgidan oshmasin`, status: 400 };
  }
  // Arxivlash sababi majburiy: keyin "nega ketdi" degan savolga javob kerak bo'ladi
  if (to === 'ARCHIVED' && reason.length < MIN_REASON_LEN) {
    return {
      ok: false,
      error: `Arxivlash sababini kiriting (kamida ${MIN_REASON_LEN} belgi)`,
      status: 400,
      code: 'REASON_REQUIRED',
    };
  }

  const leaveGroups = Boolean(input.leaveGroups);
  if (requiresNoGroups(to) && input.activeGroupCount > 0 && !leaveGroups) {
    return {
      ok: false,
      error: `O'quvchi ${input.activeGroupCount} ta guruhda. Avval guruhlardan chiqaring yoki "Guruhlardan chiqarish" ni belgilang`,
      status: 409,
      code: 'HAS_GROUPS',
    };
  }

  return {
    ok: true,
    to,
    reason: reason || null,
    leaveGroups: requiresNoGroups(to) && input.activeGroupCount > 0 && leaveGroups,
  };
}

// ---------------------------------------------------------------------------
// Ro'yxatlar (jins, smena, qarindoshlik)
// ---------------------------------------------------------------------------

export const GENDERS = ['MALE', 'FEMALE'] as const;
export type Gender = (typeof GENDERS)[number];
export const GENDER_LABELS: Record<Gender, string> = { MALE: "O'g'il bola", FEMALE: 'Qiz bola' };

export const SHIFTS = ['MORNING', 'AFTERNOON', 'EVENING'] as const;
export type Shift = (typeof SHIFTS)[number];
export const SHIFT_LABELS: Record<Shift, string> = {
  MORNING: 'Ertalabki',
  AFTERNOON: 'Kunduzgi',
  EVENING: 'Kechki',
};

export const GUARDIAN_RELATIONS = ['FATHER', 'MOTHER', 'GRANDPARENT', 'SIBLING', 'GUARDIAN', 'OTHER'] as const;
export type GuardianRelation = (typeof GUARDIAN_RELATIONS)[number];
export const GUARDIAN_RELATION_LABELS: Record<GuardianRelation, string> = {
  FATHER: 'Ota',
  MOTHER: 'Ona',
  GRANDPARENT: 'Bobo / buvi',
  SIBLING: 'Aka / opa / uka / singil',
  GUARDIAN: 'Vasiy',
  OTHER: 'Boshqa',
};

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Bo'sh bo'lsa null; ortiqcha bo'shliqlar bitta bo'shliqqa keltiriladi */
function cleanText(v: unknown, max: number, label: string): Parsed<string | null> {
  if (v === null || v === undefined) return { ok: true, data: null };
  if (typeof v !== 'string') return { ok: false, error: `${label} matn bo'lishi kerak` };
  const t = v.replace(/\s+/g, ' ').trim();
  if (!t) return { ok: true, data: null };
  if (CONTROL_CHARS.test(t)) return { ok: false, error: `${label}da noto'g'ri belgilar bor` };
  if (t.length > max) return { ok: false, error: `${label} ${max} belgidan oshmasin` };
  return { ok: true, data: t };
}

function pickEnum<T extends string>(v: unknown, list: readonly T[], label: string): Parsed<T | null> {
  if (v === null || v === undefined || v === '') return { ok: true, data: null };
  if (typeof v === 'string' && (list as readonly string[]).includes(v)) return { ok: true, data: v as T };
  return { ok: false, error: `${label} noto'g'ri` };
}

// ---------------------------------------------------------------------------
// Teglar
// ---------------------------------------------------------------------------

export const MAX_TAGS = 20;
export const MAX_TAG_LEN = 30;

/**
 * Teglar: massiv yoki vergul bilan ajratilgan matn. Bosh "#" olib tashlanadi, ortiqcha bo'shliqlar
 * bitta qilinadi, katta-kichik harfga e'tiborsiz takrorlar o'chiriladi (birinchisi qoladi).
 */
export function normalizeTags(input: unknown): Parsed<string[]> {
  let list: unknown[];
  if (input === null || input === undefined || input === '') list = [];
  else if (Array.isArray(input)) list = input;
  else if (typeof input === 'string') list = input.split(',');
  else return { ok: false, error: "Teglar ro'yxati noto'g'ri" };

  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== 'string') return { ok: false, error: "Teglar matn bo'lishi kerak" };
    const t = item.replace(/\s+/g, ' ').trim().replace(/^#+\s*/, '');
    if (!t) continue;
    if (CONTROL_CHARS.test(t)) return { ok: false, error: "Tegda noto'g'ri belgilar bor" };
    if (t.length > MAX_TAG_LEN) return { ok: false, error: `Teg ${MAX_TAG_LEN} belgidan oshmasin: "${t.slice(0, 12)}…"` };
    const key = t.toLocaleLowerCase('uz');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  if (out.length > MAX_TAGS) return { ok: false, error: `Teglar soni ${MAX_TAGS} tadan oshmasin` };
  return { ok: true, data: out };
}

// ---------------------------------------------------------------------------
// Profil maydonlari (User jadvalidagi qo'shimcha ustunlar)
// ---------------------------------------------------------------------------

export interface ProfilePatch {
  gender?: Gender | null;
  phone2?: string | null;
  address?: string | null;
  school?: string | null;
  gradeLevel?: string | null;
  shift?: Shift | null;
  registeredOn?: string | null;
  tags?: string[];
}

export const PROFILE_KEYS = [
  'gender',
  'phone2',
  'address',
  'school',
  'gradeLevel',
  'shift',
  'registeredOn',
  'tags',
] as const;

/** Faqat yuborilgan maydonlar tekshiriladi va qaytariladi (yuborilmagani o'zgarmaydi) */
export function parseProfilePatch(body: Record<string, unknown>, todayYmd: string): Parsed<ProfilePatch> {
  const data: ProfilePatch = {};

  if (body.gender !== undefined) {
    const r = pickEnum(body.gender, GENDERS, 'Jins');
    if (!r.ok) return r;
    data.gender = r.data;
  }
  if (body.shift !== undefined) {
    const r = pickEnum(body.shift, SHIFTS, 'Smena');
    if (!r.ok) return r;
    data.shift = r.data;
  }
  if (body.phone2 !== undefined) {
    const r = normalizeOptionalUzPhone(body.phone2);
    if (!r.ok) return { ok: false, error: `Qo'shimcha telefon: ${r.error}` };
    data.phone2 = r.value;
  }
  const texts: Array<['address' | 'school' | 'gradeLevel', number, string]> = [
    ['address', 200, 'Manzil'],
    ['school', 120, 'Maktab'],
    ['gradeLevel', 40, 'Sinf'],
  ];
  for (const [key, max, label] of texts) {
    if (body[key] === undefined) continue;
    const r = cleanText(body[key], max, label);
    if (!r.ok) return r;
    data[key] = r.data;
  }
  if (body.registeredOn !== undefined) {
    const v = body.registeredOn;
    if (v === null || v === '') data.registeredOn = null;
    else if (!isCalendarYmd(v)) return { ok: false, error: "Ro'yxatdan o'tgan sanani to'g'ri kiriting" };
    else if (v < '2000-01-01' || v > todayYmd) {
      return { ok: false, error: "Ro'yxatdan o'tgan sana 2000-yildan keyin va bugundan oldin bo'lishi kerak" };
    } else data.registeredOn = v;
  }
  if (body.tags !== undefined) {
    const r = normalizeTags(body.tags);
    if (!r.ok) return r;
    data.tags = r.data;
  }
  return { ok: true, data };
}

// ---------------------------------------------------------------------------
// Ota-ona / vasiy kontaktlari
// ---------------------------------------------------------------------------

export interface GuardianData {
  fullName: string;
  relation: GuardianRelation;
  phone: string | null;
  phone2: string | null;
  workplace: string | null;
  notes: string | null;
  isPrimary: boolean;
}

export const MAX_GUARDIANS = 10;

/**
 * Yaratishda (`partial: false`) ism va telefon majburiy; tahrirlashda (`partial: true`) faqat
 * yuborilgan maydonlar tekshiriladi.
 */
export function parseGuardianInput(
  body: Record<string, unknown>,
  opts: { partial: boolean }
): Parsed<Partial<GuardianData>> {
  const data: Partial<GuardianData> = {};

  if (body.fullName !== undefined || !opts.partial) {
    const r = cleanText(body.fullName, 120, 'Ism');
    if (!r.ok) return r;
    if (!r.data || r.data.length < 2) return { ok: false, error: 'Ota-ona yoki vasiyning ismini kiriting' };
    data.fullName = r.data;
  }
  if (body.relation !== undefined || !opts.partial) {
    const r = pickEnum(body.relation ?? 'OTHER', GUARDIAN_RELATIONS, 'Qarindoshlik');
    if (!r.ok) return r;
    data.relation = r.data ?? 'OTHER';
  }
  if (body.phone !== undefined || !opts.partial) {
    const r = normalizeOptionalUzPhone(body.phone);
    if (!r.ok) return { ok: false, error: `Telefon: ${r.error}` };
    if (!r.value) {
      return { ok: false, error: opts.partial ? "Telefon raqamini bo'sh qoldirib bo'lmaydi" : 'Telefon raqamini kiriting' };
    }
    data.phone = r.value;
  }
  if (body.phone2 !== undefined) {
    const r = normalizeOptionalUzPhone(body.phone2);
    if (!r.ok) return { ok: false, error: `Qo'shimcha telefon: ${r.error}` };
    data.phone2 = r.value;
  }
  if (body.workplace !== undefined) {
    const r = cleanText(body.workplace, 120, 'Ish joyi');
    if (!r.ok) return r;
    data.workplace = r.data;
  }
  if (body.notes !== undefined) {
    const r = cleanText(body.notes, 300, 'Izoh');
    if (!r.ok) return r;
    data.notes = r.data;
  }
  if (body.isPrimary !== undefined) data.isPrimary = body.isPrimary === true;
  return { ok: true, data };
}

// ---------------------------------------------------------------------------
// Izohlar
// ---------------------------------------------------------------------------

export const MAX_NOTE_LEN = 2000;

export function parseNoteText(v: unknown): Parsed<string> {
  if (typeof v !== 'string') return { ok: false, error: 'Izoh matnini kiriting' };
  // Qator uzilishlari saqlanadi, ortiqcha bo'sh joylar tozalanadi
  const t = v.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!t) return { ok: false, error: 'Izoh matnini kiriting' };
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(t)) return { ok: false, error: "Izohda noto'g'ri belgilar bor" };
  if (t.length > MAX_NOTE_LEN) return { ok: false, error: `Izoh ${MAX_NOTE_LEN} belgidan oshmasin` };
  return { ok: true, data: t };
}

// ---------------------------------------------------------------------------
// Ko'rsatish yordamchilari
// ---------------------------------------------------------------------------

/** Yoshni tug'ilgan sanadan hisoblash (bugungi Toshkent sanasi bilan) */
export function ageFromBirthDate(birthDate: string | null | undefined, todayYmd: string): number | null {
  if (!birthDate || !isYmd(birthDate) || birthDate > todayYmd) return null;
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const [ty, tm, td] = todayYmd.split('-').map(Number);
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}
