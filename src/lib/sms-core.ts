/**
 * SMS va avtomatik xabarlar uchun sof funksiyalar (bazaga tegmaydi).
 * Serverda ham, `node --test` da ham ishlaydi, shuning uchun `@/` importlari yo'q.
 */
import { normalizeUzPhone } from './phone.ts';
import { formatMoney } from './money-input.ts';

// Yagona formatlovchi `money-input.ts`da; eski nom saqlanadi (`S.formatMoney`, testlar)
export { formatMoney };

// ---------------------------------------------------------------------------
// Hodisalar (avtomatik qoidalar)
// ---------------------------------------------------------------------------

export const MESSAGE_EVENTS = [
  'PAYMENT', 'GROUP_ADD', 'DEBT', 'ABSENT', 'BIRTHDAY',
  // Phase 18
  'REGISTRATION', 'TRIAL_REMINDER', 'LATE', 'UPCOMING_PAYMENT', 'SUBSCRIPTION_EXPIRY', 'EXAM_RESULT', 'NEW_HOMEWORK', 'SCHEDULE_CHANGE',
] as const;
export type MessageEvent = (typeof MESSAGE_EVENTS)[number];

export const isMessageEvent = (v: unknown): v is MessageEvent =>
  typeof v === 'string' && (MESSAGE_EVENTS as readonly string[]).includes(v);

export const EVENT_LABELS: Record<MessageEvent, string> = {
  PAYMENT: "To'lov qabul qilindi",
  GROUP_ADD: "Guruhga qo'shildi",
  DEBT: 'Qarzdorlik eslatmasi',
  ABSENT: 'Darsga kelmadi',
  BIRTHDAY: "Tug'ilgan kun tabrigi",
  REGISTRATION: "Ro'yxatdan o'tdi",
  TRIAL_REMINDER: 'Sinov darsi eslatmasi',
  LATE: 'Darsga kechikdi',
  UPCOMING_PAYMENT: "Yaqinlashayotgan to'lov",
  SUBSCRIPTION_EXPIRY: 'Guruh (kurs) tugashi',
  EXAM_RESULT: 'Imtihon natijasi',
  NEW_HOMEWORK: 'Yangi uy vazifasi',
  SCHEDULE_CHANGE: "Dars jadvali o'zgardi",
};

export const EVENT_HINTS: Record<MessageEvent, string> = {
  PAYMENT: "To'lov kiritilganda darhol yuboriladi.",
  GROUP_ADD: "O'quvchi guruhga qo'shilganda (yoki ko'chirilganda) yuboriladi.",
  DEBT: "Har kuni ertalab tekshiriladi: tanlangan kunlarda qarzdor o'quvchilarga yuboriladi.",
  ABSENT: 'Davomatda "Kelmadi" belgilanganda yuboriladi.',
  BIRTHDAY: "Har kuni ertalab: tug'ilgan kuni bugun bo'lgan o'quvchilarga.",
  REGISTRATION: "Yangi o'quvchi qo'shilganda (yoki lid o'quvchiga aylanganda) yuboriladi. Excel orqali import qilinganda yuborilmaydi.",
  TRIAL_REMINDER: "Har kuni ertalab: sinov darsiga belgilangan kun qolganda lidga (va bog'langan o'quvchiga) yuboriladi.",
  LATE: 'Davomatda "Kechikdi" belgilanganda yuboriladi.',
  UPCOMING_PAYMENT: "Tanlangan kunlarda: balansi keyingi oylik to'lovga yetmaydigan (lekin qarzi yo'q) o'quvchilarga.",
  SUBSCRIPTION_EXPIRY: "Har kuni ertalab: guruhning tugash sanasiga belgilangan kun qolganda guruh o'quvchilariga.",
  EXAM_RESULT: "Imtihon natijasi e'lon qilinganda (natijani yuborish tugmasi bilan) yuboriladi.",
  NEW_HOMEWORK: "Dars uchun yangi uy vazifasi berilganda guruh o'quvchilariga yuboriladi.",
  SCHEDULE_CHANGE: "Dars ko'chirilsa yoki bekor qilinsa, guruh o'quvchilariga yuboriladi.",
};

/** Qoida ishlatilmaganda (bo'sh matn) standart matnlar */
export const DEFAULT_TEXTS: Record<MessageEvent, { student: string; parent: string }> = {
  PAYMENT: {
    student: "{school}: {amount} so'm to'lovingiz qabul qilindi. Balans: {balance} so'm.",
    parent: "{school}: {student} uchun {amount} so'm to'lov qabul qilindi. Balans: {balance} so'm.",
  },
  GROUP_ADD: {
    student: '{school}: siz {group} guruhiga qo\'shildingiz. Darslar boshlanish sanasi: {date}.',
    parent: "{school}: {student} {group} guruhiga qo'shildi ({date}).",
  },
  DEBT: {
    student: "{school}: hurmatli {student}, sizning qarzingiz {debt} so'm. Iltimos, to'lovni amalga oshiring.",
    parent: "{school}: {student} bo'yicha qarzdorlik {debt} so'm. Iltimos, to'lovni amalga oshiring.",
  },
  ABSENT: {
    student: '{school}: {student}, siz bugun ({date}) {group} darsiga kelmadingiz.',
    parent: '{school}: {student} bugun ({date}) {group} darsiga kelmadi.',
  },
  BIRTHDAY: {
    student: "{school}: hurmatli {student}, tug'ilgan kuningiz bilan tabriklaymiz!",
    parent: "{school}: {student}ni tug'ilgan kuni bilan tabriklaymiz!",
  },
  REGISTRATION: {
    student: "{school}: {student}, ro'yxatdan o'tganingiz bilan tabriklaymiz!",
    parent: "{school}: {student} markazimizda ro'yxatdan o'tdi.",
  },
  TRIAL_REMINDER: {
    student: '{school}: {student}, sinov darsingiz {date} kuni {time} da ({title}). Kutib qolamiz!',
    parent: '{school}: {student} sinov darsi {date} kuni {time} da ({title}).',
  },
  LATE: {
    student: '{school}: {student}, siz bugun ({date}) {group} darsiga kechikdingiz.',
    parent: '{school}: {student} bugun ({date}) {group} darsiga kechikdi.',
  },
  UPCOMING_PAYMENT: {
    student: "{school}: {student}, keyingi oylik to'lov yaqinlashmoqda. Balansingiz: {balance} so'm.",
    parent: "{school}: {student} uchun keyingi oylik to'lov yaqinlashmoqda. Balans: {balance} so'm.",
  },
  SUBSCRIPTION_EXPIRY: {
    student: "{school}: {student}, {group} guruhi {date} da tugaydi. Davom etish uchun biz bilan bog'laning.",
    parent: "{school}: {student}ning {group} guruhi {date} da tugaydi. Davom etish uchun bog'laning.",
  },
  EXAM_RESULT: {
    student: "{school}: {student}, \"{title}\" imtihon natijangiz: {value}.",
    parent: "{school}: {student}ning \"{title}\" imtihon natijasi: {value}.",
  },
  NEW_HOMEWORK: {
    student: '{school}: {group} guruhiga yangi uy vazifasi: {title}. Muddat: {date}.',
    parent: '{school}: {student} uchun {group} guruhida yangi uy vazifasi: {title}. Muddat: {date}.',
  },
  SCHEDULE_CHANGE: {
    student: "{school}: {group} guruhi jadvali o'zgardi: {title}.",
    parent: "{school}: {student}ning {group} guruhi jadvali o'zgardi: {title}.",
  },
};

/** Har kuni ertalab cron tekshiradigan hodisalar (qolganlari voqea bo'yicha darhol ishlaydi) */
export const DAILY_EVENTS = ['DEBT', 'BIRTHDAY', 'TRIAL_REMINDER', 'UPCOMING_PAYMENT', 'SUBSCRIPTION_EXPIRY'] as const;
export const DAYS_BEFORE_EVENTS = ['TRIAL_REMINDER', 'SUBSCRIPTION_EXPIRY'] as const;
export const DAYS_OF_MONTH_EVENTS = ['DEBT', 'UPCOMING_PAYMENT'] as const;

export const MESSAGE_CHANNELS = ['SMS', 'TELEGRAM'] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

export const STATUS_LABELS: Record<string, string> = {
  PENDING: 'Navbatda',
  QUEUED: 'Navbatda (jim soat)',
  SENT: 'Yuborildi',
  DRY_RUN: 'Sinov (yuborilmadi)',
  FAILED: 'Xato',
  SKIPPED: "O'tkazib yuborildi",
};

// ---------------------------------------------------------------------------
// Shablon
// ---------------------------------------------------------------------------

export const TEMPLATE_VARS = ['student', 'group', 'date', 'balance', 'debt', 'amount', 'school', 'title', 'time', 'value'] as const;
export type TemplateVar = (typeof TEMPLATE_VARS)[number];
export type TemplateVars = Partial<Record<TemplateVar, string | number | null | undefined>>;

export const TEMPLATE_VAR_LABELS: Record<TemplateVar, string> = {
  student: "O'quvchi ismi",
  group: 'Guruh',
  date: 'Sana',
  balance: 'Balans',
  debt: 'Qarz summasi',
  amount: "To'lov summasi",
  school: 'Markaz nomi',
  title: 'Nom (imtihon, vazifa, sinov kursi)',
  time: 'Vaqt',
  value: 'Natija',
};

/** {student} kabi o'zgaruvchilarni almashtiradi. Noma'lum yoki bo'sh o'zgaruvchi bo'sh satr bo'ladi. */
export function renderTemplate(text: string, vars: TemplateVars): string {
  return text
    .replace(/\{(\w+)\}/g, (whole, name: string) => {
      if (!(TEMPLATE_VARS as readonly string[]).includes(name)) return whole;
      const v = vars[name as TemplateVar];
      if (v === null || v === undefined) return '';
      return typeof v === 'number' ? formatMoney(v) : v;
    })
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/** Matnda ishlatilgan, lekin noma'lum o'zgaruvchilar (masalan {ism}) */
export function unknownVars(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\{(\w+)\}/g)) {
    if (!(TEMPLATE_VARS as readonly string[]).includes(m[1])) out.add(m[1]);
  }
  return [...out];
}

// ---------------------------------------------------------------------------
// SMS uzunligi
// ---------------------------------------------------------------------------

const GSM_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?' +
  '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXT = '^{}\\[~]|€\f';
const GSM_BASIC_SET = new Set(GSM_BASIC);
const GSM_EXT_SET = new Set(GSM_EXT);

/**
 * O'zbek lotin yozuvidagi oʻ/gʻ belgilari (ʻ ʼ ‘ ’) va “ ” qo'shtirnoqlar SMS'ni Unicode'ga
 * (70 belgi) o'tkazib yuboradi. Ular oddiy ' va " ga almashtiriladi: SMS 160 belgili bo'ladi.
 */
export function smsSafeText(text: string): string {
  return text
    .replace(/[ʻʼ‘’`´]/g, "'")
    .replace(/[“”«»„]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/ /g, ' ')
    .replace(/…/g, '...');
}

export interface SmsInfo {
  encoding: 'GSM7' | 'UCS2';
  /** Belgilar soni (GSM kengaytma belgilari 2 ta hisoblanadi) */
  chars: number;
  parts: number;
  /** Shu kodlashda bitta qismga sig'adigan belgilar */
  perPart: number;
  /** Joriy oxirgi qismda qolgan joy */
  remaining: number;
}

/** Latin (GSM-7): 160, ko'p qismli 153; Kirill / Unicode (UCS-2): 70, ko'p qismli 67. */
export function smsInfo(text: string): SmsInfo {
  let gsm = true;
  let septets = 0;
  for (const ch of text) {
    if (GSM_BASIC_SET.has(ch)) septets += 1;
    else if (GSM_EXT_SET.has(ch)) septets += 2;
    else {
      gsm = false;
      break;
    }
  }
  if (gsm) {
    const parts = septets === 0 ? 0 : septets <= 160 ? 1 : Math.ceil(septets / 153);
    const perPart = parts > 1 ? 153 : 160;
    return { encoding: 'GSM7', chars: septets, parts, perPart, remaining: parts === 0 ? 160 : parts * perPart - septets };
  }
  // UCS-2: 16 bitli birliklar (emoji = 2)
  const units = text.length;
  const parts = units <= 70 ? 1 : Math.ceil(units / 67);
  const perPart = parts > 1 ? 67 : 70;
  return { encoding: 'UCS2', chars: units, parts, perPart, remaining: parts * perPart - units };
}

/** SMS uchun eng ko'p qism (taxminan 1000 belgi lotin) */
export const MAX_SMS_PARTS = 6;

// ---------------------------------------------------------------------------
// Telefon
// ---------------------------------------------------------------------------

/** Eskiz formati: 998901234567 ("+" siz). Noto'g'ri raqam uchun null. */
export function smsPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const r = normalizeUzPhone(phone);
  return r.ok ? r.value.slice(1) : null;
}

// ---------------------------------------------------------------------------
// Takror yubormaslik va jadval
// ---------------------------------------------------------------------------

/** Avtomatik xabarning takrorlanmas kaliti: markaz + hodisa + manba + qabul qiluvchi + kanal */
export function dedupeKey(parts: {
  centerId: string;
  event: MessageEvent;
  ref: string;
  recipient: string;
  channel: MessageChannel;
}): string {
  return [parts.centerId, parts.event, parts.ref, parts.recipient, parts.channel].join(':');
}

/** "5, 20,31" → [5, 20, 31] (1–31, takrorsiz, saralangan). Noto'g'ri qiymat null. */
export function parseDaysOfMonth(raw: string | null | undefined): number[] | null {
  const s = String(raw ?? '').trim();
  if (!s) return [];
  const out = new Set<number>();
  for (const piece of s.split(/[\s,;]+/).filter(Boolean)) {
    if (!/^\d{1,2}$/.test(piece)) return null;
    const n = Number(piece);
    if (n < 1 || n > 31) return null;
    out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}

function daysInMonth(ymd: string): number {
  const [y, m] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Qarz eslatmasi bugun yuboriladimi. Bo'sh ro'yxat = har kuni.
 * Oyda yo'q kun (masalan 31) oyning oxirgi kunida ishlaydi.
 */
export function isDebtDay(days: number[], ymd: string): boolean {
  if (days.length === 0) return true;
  const day = Number(ymd.slice(8, 10));
  const last = daysInMonth(ymd);
  return days.some((d) => d === day || (d > last && day === last));
}

/** Tug'ilgan kun bugunmi (29-fevral kabisa bo'lmagan yilda 28-fevralda) */
export function isBirthday(birthDate: string | null | undefined, ymd: string): boolean {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return false;
  const md = birthDate.slice(5);
  const today = ymd.slice(5);
  if (md === today) return true;
  return md === '02-29' && today === '02-28' && daysInMonth(ymd) === 28;
}

/** Tug'ilgan sana tekshiruvi (YYYY-MM-DD, 1900 dan bugungacha) */
export function isValidBirthDate(v: unknown, todayYmd: string): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return false;
  return y >= 1900 && v <= todayYmd;
}

// ---------------------------------------------------------------------------
// Ommaviy yuborish auditoriyasi
// ---------------------------------------------------------------------------

export const AUDIENCE_TYPES = ['groups', 'courses', 'students', 'debtors', 'leads'] as const;
export type AudienceType = (typeof AUDIENCE_TYPES)[number];

export const AUDIENCE_LABELS: Record<AudienceType, string> = {
  groups: 'Guruhlar',
  courses: 'Kurslar',
  students: "O'quvchilar (holati bo'yicha)",
  debtors: 'Qarzdorlar',
  leads: 'Lidlar',
};

export interface Audience {
  type: AudienceType;
  groupIds: string[];
  courseIds: string[];
  /** students: ACTIVE | INACTIVE | ALL */
  studentStatus: 'ACTIVE' | 'INACTIVE' | 'ALL';
  /** debtors: shu summadan katta qarz */
  minDebt: number;
  /** leads: LeadStatus qiymatlari (bo'sh = hammasi) */
  leadStatuses: string[];
}

const LEAD_STATUSES = ['NEW', 'CONTACTED', 'TRIAL', 'ENROLLED', 'LOST'];
const strList = (v: unknown, max = 200): string[] =>
  Array.isArray(v) ? [...new Set(v.map((x) => String(x)).filter((x) => x && x.length <= 64))].slice(0, max) : [];

/** Mijozdan kelgan auditoriyani tekshirish */
export function parseAudience(raw: unknown): { ok: true; audience: Audience } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const type = r.type as AudienceType;
  if (!(AUDIENCE_TYPES as readonly string[]).includes(type)) {
    return { ok: false, error: 'Auditoriyani tanlang' };
  }
  const audience: Audience = {
    type,
    groupIds: strList(r.groupIds),
    courseIds: strList(r.courseIds),
    studentStatus: r.studentStatus === 'INACTIVE' || r.studentStatus === 'ALL' ? r.studentStatus : 'ACTIVE',
    minDebt: Math.max(0, Math.min(1_000_000_000, Math.round(Number(r.minDebt) || 0))),
    leadStatuses: strList(r.leadStatuses).filter((s) => LEAD_STATUSES.includes(s)),
  };
  if (type === 'groups' && audience.groupIds.length === 0) return { ok: false, error: 'Kamida bitta guruhni tanlang' };
  if (type === 'courses' && audience.courseIds.length === 0) return { ok: false, error: 'Kamida bitta kursni tanlang' };
  return { ok: true, audience };
}

// ---------------------------------------------------------------------------
// Jim soatlar (Asia/Tashkent). Avtomatik xabarlar shu oraliqda yuborilmaydi, navbatda kutadi va keyingi
// cron yoki hodisada yuboriladi (soat tugashi bilan emas).
// ---------------------------------------------------------------------------

export const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Ikkalasi ham "HH:MM" va farqli bo'lsa yoki ikkalasi ham bo'sh (jim soat yo'q) bo'lsa to'g'ri */
export function parseQuiet(from: unknown, to: unknown): { ok: true; from: string | null; to: string | null } | { ok: false; error: string } {
  const f = typeof from === 'string' ? from.trim() : '';
  const t = typeof to === 'string' ? to.trim() : '';
  if (!f && !t) return { ok: true, from: null, to: null };
  if (!HM_RE.test(f) || !HM_RE.test(t)) return { ok: false, error: "Vaqtni SS:DD ko'rinishida kiriting (masalan 22:00)" };
  if (f === t) return { ok: false, error: "Boshlanish va tugash vaqti bir xil bo'lmasin" };
  return { ok: true, from: f, to: t };
}

/** `hm` jim oraliqda (yarim ochiq [from, to); yarim tundan o'tishi mumkin: 22:00–08:00) */
export function inQuietHours(hm: string, from: string | null | undefined, to: string | null | undefined): boolean {
  if (!from || !to || !HM_RE.test(from) || !HM_RE.test(to) || !HM_RE.test(hm) || from === to) return false;
  return from < to ? hm >= from && hm < to : hm >= from || hm < to;
}

/** Toshkent vaqti bilan "HH:MM" */
export function tashkentHm(d: Date): string {
  const t = new Date(d.getTime() + 5 * 3600e3);
  return `${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Qayta urinish
// ---------------------------------------------------------------------------

export const MAX_RETRY_ATTEMPTS = 3;
/** Qayta urinish foydasiz xatolar: ma'lumot yo'q yoki matn yaroqsiz */
const PERMANENT = ["Telefon raqami yo'q", 'Telegram ulanmagan', 'Matn juda uzun', 'Telegram bot ulanmagan'];

export function isRetryable(log: { status: string; error?: string | null; attempts: number }): boolean {
  if (log.status !== 'FAILED' || log.attempts >= MAX_RETRY_ATTEMPTS) return false;
  return !PERMANENT.some((p) => (log.error ?? '').includes(p));
}

/** "Necha kun oldin": 0–30 butun son */
export function parseDaysBefore(v: unknown): number | null {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 30 ? n : NaN;
}

/** YYYY-MM-DD + n kun */
export function addDaysYmd(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

/** Namunaviy qiymatlar (ko'rib chiqish uchun) */
export const SAMPLE_VARS: Record<TemplateVar, string | number> = {
  student: 'Ali Valiyev', group: 'Ingliz tili A1', date: '25.12.2026', balance: 120000, debt: 0, amount: 500000,
  school: 'EXXO Markaz', title: 'Unit 3 testi', time: '15:00', value: '86%',
};

/** Matnni namunaviy (yoki berilgan) qiymatlar bilan ko'rsatadi va SMS hajmini hisoblaydi */
export function previewText(text: string, vars: TemplateVars = SAMPLE_VARS) {
  const rendered = smsSafeText(renderTemplate(text, vars));
  return { text: rendered, sms: smsInfo(rendered), unknown: unknownVars(text) };
}
