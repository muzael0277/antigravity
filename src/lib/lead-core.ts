/**
 * Savdo CRM (lidlar) uchun sof mantiq: bosqich/manba/sabab kiritishi, teglar, eslatma, UTM, ommaviy forma va qabul API
 * tekshiruvi, API kalit yaratish/xeshlash. DB bilan ishlamaydi (testlar: lead-core.test.ts).
 * Faqat `node:crypto` ishlatadi, shuning uchun brauzer komponentlaridan import qilinmaydi (server va testlar uchun).
 */
import { createHash, randomBytes } from 'node:crypto';

export type ParseResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** Eski `LeadStatus` enum qiymatlari: hisobotlar, KPI va AI agent shularga tayanadi */
export const LEGACY_STATUSES = ['NEW', 'CONTACTED', 'TRIAL', 'ENROLLED', 'LOST'] as const;
export type LegacyStatus = (typeof LEGACY_STATUSES)[number];
export const LEGACY_SOURCES = ['INSTAGRAM', 'TELEGRAM', 'PHONE', 'REFERRAL', 'OTHER'] as const;
export type LegacySource = (typeof LEGACY_SOURCES)[number];

export const STAGE_COLORS = ['primary', 'info', 'warning', 'success', 'danger', 'neutral'] as const;
export type StageColor = (typeof STAGE_COLORS)[number];

export const STATUS_LABELS: Record<LegacyStatus, string> = {
  NEW: 'Yangi',
  CONTACTED: "Bog'lanildi",
  TRIAL: 'Sinov darsi',
  ENROLLED: "O'quvchi bo'ldi",
  LOST: 'Rad etildi',
};

export interface DefaultStage {
  name: string;
  baseStatus: LegacyStatus;
  color: StageColor;
}
/** Har markazga birinchi ochilganda yaratiladigan bosqichlar (eski 5 ta holatga mos) */
export const DEFAULT_STAGES: readonly DefaultStage[] = [
  { name: 'Yangi', baseStatus: 'NEW', color: 'primary' },
  { name: "Bog'lanildi", baseStatus: 'CONTACTED', color: 'warning' },
  { name: 'Sinov darsi', baseStatus: 'TRIAL', color: 'info' },
  { name: "O'quvchi bo'ldi", baseStatus: 'ENROLLED', color: 'success' },
  { name: 'Rad etildi', baseStatus: 'LOST', color: 'danger' },
];

export const DEFAULT_SOURCE_NAMES: Record<LegacySource, string> = {
  INSTAGRAM: 'Instagram',
  TELEGRAM: 'Telegram',
  PHONE: 'Telefon',
  REFERRAL: 'Tavsiya',
  OTHER: 'Boshqa',
};

export const DEFAULT_LOST_REASONS: readonly string[] = [
  'Narxi qimmat',
  'Vaqti mos kelmadi',
  'Boshqa markazni tanladi',
  'Javob bermadi',
  'Qiziqmadi',
  'Manzil uzoq',
  'Boshqa',
];

const clean = (v: unknown, max: number): string | null => {
  const s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : typeof v === 'number' ? String(v) : '';
  return s ? s.slice(0, max) : null;
};

// ---------------------------------------------------------------------------
// Telefon bo'yicha takror aniqlash
// ---------------------------------------------------------------------------

/** Oxirgi 9 raqam: +998 / 8 / bo'shliq farqlari hisobga olinmaydi */
export function phoneTail(phone: string | null | undefined): string {
  return String(phone ?? '').replace(/\D/g, '').slice(-9);
}

export function samePhone(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = phoneTail(a);
  return x.length >= 7 && x === phoneTail(b);
}

// ---------------------------------------------------------------------------
// Bosqich, manba, yo'qotish sababi
// ---------------------------------------------------------------------------

/** Manba va sabab uchun oddiy nom */
export function parseNameInput(body: Record<string, unknown>, label: string, partial: boolean): ParseResult<{ name?: string; isActive?: boolean; position?: number }> {
  const out: { name?: string; isActive?: boolean; position?: number } = {};
  if (!partial || body.name !== undefined) {
    const name = clean(body.name, 60);
    if (!name) return { ok: false, error: `${label} nomini kiriting` };
    out.name = name;
  }
  if (body.isActive !== undefined) out.isActive = body.isActive === true;
  if (body.position !== undefined) {
    const n = Number(body.position);
    if (!Number.isInteger(n) || n < 0 || n > 1000) return { ok: false, error: "Tartib raqami noto'g'ri" };
    out.position = n;
  }
  return { ok: true, data: out };
}

export interface StageInput {
  name?: string;
  color?: StageColor;
  baseStatus?: LegacyStatus;
  position?: number;
  isActive?: boolean;
}

export function parseStageInput(body: Record<string, unknown>, partial: boolean): ParseResult<StageInput> {
  const base = parseNameInput(body, 'Bosqich', partial);
  if (!base.ok) return base;
  const out: StageInput = { ...base.data };
  if (body.color !== undefined) {
    if (!(STAGE_COLORS as readonly string[]).includes(String(body.color))) return { ok: false, error: "Rang noto'g'ri" };
    out.color = body.color as StageColor;
  }
  if (!partial || body.baseStatus !== undefined) {
    if (!(LEGACY_STATUSES as readonly string[]).includes(String(body.baseStatus))) {
      return { ok: false, error: "Bosqich turini tanlang (yangi, bog'lanildi, sinov, o'quvchi bo'ldi, rad etildi)" };
    }
    out.baseStatus = body.baseStatus as LegacyStatus;
  }
  return { ok: true, data: out };
}

/**
 * Bosqichni o'chirish yoki o'chirib qo'yish mumkinmi. Xato matnini qaytaradi, bo'lmasa null.
 * Qoidalar: lidi bor bosqichni olib tashlab bo'lmaydi; "Yangi", "O'quvchi bo'ldi" va "Rad etildi" turlaridan
 * har birida kamida bitta faol bosqich qolishi shart (yangi lid, o'quvchiga aylantirish va yo'qotish shularga tayanadi).
 */
export function stageRemovalBlock(
  stages: { id: string; baseStatus: LegacyStatus; isActive: boolean }[],
  stageId: string,
  leadCount: number
): string | null {
  const stage = stages.find((s) => s.id === stageId);
  if (!stage) return 'Bosqich topilmadi';
  if (leadCount > 0) return `Bu bosqichda ${leadCount} ta lid bor: avval ularni boshqa bosqichga o'tkazing`;
  if (stage.isActive && ['NEW', 'ENROLLED', 'LOST'].includes(stage.baseStatus)) {
    const others = stages.filter((s) => s.id !== stageId && s.isActive && s.baseStatus === stage.baseStatus);
    if (others.length === 0) return `"${STATUS_LABELS[stage.baseStatus]}" turidagi kamida bitta faol bosqich qolishi kerak`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Teglar, eslatma, UTM
// ---------------------------------------------------------------------------

export const MAX_TAGS = 10;

export function normalizeTags(raw: unknown): ParseResult<string[]> {
  if (!Array.isArray(raw)) return { ok: false, error: "Teglar ro'yxat bo'lishi kerak" };
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of raw) {
    const s = clean(t, 30);
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  if (out.length > MAX_TAGS) return { ok: false, error: `Ko'pi bilan ${MAX_TAGS} ta teg qo'yish mumkin` };
  return { ok: true, data: out };
}

/** Keyingi bog'lanish eslatmasi: `followUpAt` (ISO yoki YYYY-MM-DDTHH:mm), `null` = olib tashlash */
export function parseFollowUp(
  body: Record<string, unknown>,
  now: Date
): ParseResult<{ followUpAt?: Date | null; followUpNote?: string | null }> {
  const out: { followUpAt?: Date | null; followUpNote?: string | null } = {};
  if (body.followUpAt !== undefined) {
    if (body.followUpAt === null || body.followUpAt === '') out.followUpAt = null;
    else {
      const d = new Date(String(body.followUpAt));
      if (Number.isNaN(d.getTime())) return { ok: false, error: "Eslatma vaqti noto'g'ri" };
      if (d.getTime() < now.getTime() - 60_000) return { ok: false, error: "Eslatma vaqti o'tmishda bo'lmasin" };
      if (d.getTime() > now.getTime() + 366 * 86_400_000) return { ok: false, error: 'Eslatma vaqti bir yildan uzoq bo\'lmasin' };
      out.followUpAt = d;
    }
  }
  if (body.followUpNote !== undefined) out.followUpNote = clean(body.followUpNote, 300);
  if (out.followUpAt === null) out.followUpNote = null;
  return { ok: true, data: out };
}

export interface Utm {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  referrer: string | null;
}

/** `utm_source` ham, `utmSource` ham qabul qilinadi */
export function parseUtm(body: Record<string, unknown>): Utm {
  const pick = (a: string, b: string, max = 100) => clean(body[a] ?? body[b], max);
  return {
    utmSource: pick('utm_source', 'utmSource'),
    utmMedium: pick('utm_medium', 'utmMedium'),
    utmCampaign: pick('utm_campaign', 'utmCampaign'),
    utmContent: pick('utm_content', 'utmContent'),
    utmTerm: pick('utm_term', 'utmTerm'),
    referrer: clean(body.referrer, 300),
  };
}

// ---------------------------------------------------------------------------
// Ommaviy forma sozlamasi va yuborilgan ma'lumot
// ---------------------------------------------------------------------------

export const STANDARD_FIELDS = ['course', 'branch', 'preferredTime', 'comment'] as const;
export type StandardField = (typeof STANDARD_FIELDS)[number];
export type FieldMode = 'off' | 'optional' | 'required';
export const STANDARD_FIELD_LABELS: Record<StandardField, string> = {
  course: 'Kurs',
  branch: 'Filial',
  preferredTime: 'Qulay vaqt',
  comment: 'Izoh',
};

export interface CustomFieldDef {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select';
  required: boolean;
  options?: string[];
}
export interface FormConfig {
  standard: Record<StandardField, FieldMode>;
  custom: CustomFieldDef[];
}

export const DEFAULT_FORM_CONFIG: FormConfig = {
  standard: { course: 'optional', branch: 'off', preferredTime: 'optional', comment: 'off' },
  custom: [],
};

export const MAX_CUSTOM_FIELDS = 8;

export function parseFormConfig(raw: unknown): ParseResult<FormConfig> {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const std = (o.standard && typeof o.standard === 'object' ? o.standard : {}) as Record<string, unknown>;
  const standard = { ...DEFAULT_FORM_CONFIG.standard };
  for (const f of STANDARD_FIELDS) {
    if (std[f] === undefined) continue;
    if (!['off', 'optional', 'required'].includes(String(std[f]))) return { ok: false, error: `"${STANDARD_FIELD_LABELS[f]}" maydoni sozlamasi noto'g'ri` };
    standard[f] = std[f] as FieldMode;
  }
  const custom: CustomFieldDef[] = [];
  const list = Array.isArray(o.custom) ? o.custom : [];
  if (list.length > MAX_CUSTOM_FIELDS) return { ok: false, error: `Ko'pi bilan ${MAX_CUSTOM_FIELDS} ta maxsus maydon` };
  for (const item of list) {
    const d = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const label = clean(d.label, 60);
    const key = clean(d.key, 40);
    if (!label || !key || !/^[a-z][a-z0-9_]*$/.test(key)) return { ok: false, error: "Maxsus maydon nomi yoki kaliti noto'g'ri (kalit: kichik lotin harf, raqam, _)" };
    if (custom.some((c) => c.key === key)) return { ok: false, error: `Maxsus maydon kaliti takrorlangan: ${key}` };
    const type = String(d.type);
    if (type !== 'text' && type !== 'number' && type !== 'select') return { ok: false, error: "Maxsus maydon turi noto'g'ri" };
    let options: string[] | undefined;
    if (type === 'select') {
      options = (Array.isArray(d.options) ? d.options : []).map((x) => clean(x, 60)).filter((x): x is string => !!x).slice(0, 20);
      if (options.length < 2) return { ok: false, error: `"${label}": kamida 2 ta variant kiriting` };
    }
    custom.push({ key, label, type, required: d.required === true, ...(options ? { options } : {}) });
  }
  return { ok: true, data: { standard, custom } };
}

export interface Submission {
  fullName: string;
  phone: string; // xom kiritish: normallashtirish chaqiruvchida (`normalizeUzPhone`)
  courseName: string | null;
  branchName: string | null;
  preferredTime: string | null;
  notes: string | null;
  customFields: Record<string, string | number>;
  utm: Utm;
}

/** Ommaviy forma yoki qabul API'si kiritishini tekshiradi. `cfg` yo'q bo'lsa hamma standart maydon ixtiyoriy (API). */
export function parseSubmission(body: Record<string, unknown>, cfg?: FormConfig): ParseResult<Submission> {
  const fullName = clean(body.fullName ?? body.name, 120);
  if (!fullName || fullName.length < 2) return { ok: false, error: 'Ism va familiyani kiriting' };
  const phone = clean(body.phone, 30);
  if (!phone) return { ok: false, error: 'Telefon raqamini kiriting' };
  const mode = (f: StandardField): FieldMode => (cfg ? cfg.standard[f] : 'optional');
  const need = (f: StandardField, v: string | null) => mode(f) === 'required' && !v;
  const courseName = mode('course') === 'off' ? null : clean(body.courseName ?? body.course, 120);
  const branchName = mode('branch') === 'off' ? null : clean(body.branchName ?? body.branch, 120);
  const preferredTime = mode('preferredTime') === 'off' ? null : clean(body.preferredTime, 80);
  const notes = mode('comment') === 'off' ? null : clean(body.notes ?? body.comment, 1000);
  if (need('course', courseName)) return { ok: false, error: 'Kursni tanlang' };
  if (need('branch', branchName)) return { ok: false, error: 'Filialni tanlang' };
  if (need('preferredTime', preferredTime)) return { ok: false, error: 'Qulay vaqtni kiriting' };
  if (need('comment', notes)) return { ok: false, error: 'Izohni kiriting' };

  const customFields: Record<string, string | number> = {};
  const given = (body.customFields && typeof body.customFields === 'object' && !Array.isArray(body.customFields) ? body.customFields : {}) as Record<string, unknown>;
  if (cfg) {
    for (const def of cfg.custom) {
      const raw = given[def.key];
      const text = clean(raw, 200);
      if (!text) {
        if (def.required) return { ok: false, error: `"${def.label}" maydonini to'ldiring` };
        continue;
      }
      if (def.type === 'number') {
        const n = Number(text);
        if (!Number.isFinite(n)) return { ok: false, error: `"${def.label}" raqam bo'lishi kerak` };
        customFields[def.key] = n;
      } else if (def.type === 'select') {
        if (!def.options?.includes(text)) return { ok: false, error: `"${def.label}": variantlardan birini tanlang` };
        customFields[def.key] = text;
      } else customFields[def.key] = text;
    }
  } else {
    // Qabul API'si: ko'pi bilan 10 ta oddiy qiymat
    const keys = Object.keys(given);
    if (keys.length > 10) return { ok: false, error: "Ko'pi bilan 10 ta maxsus maydon" };
    for (const k of keys) {
      if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(k)) return { ok: false, error: `Maxsus maydon kaliti noto'g'ri: ${k}` };
      const v = given[k];
      if (typeof v === 'number' && Number.isFinite(v)) customFields[k] = v;
      else if (typeof v === 'string') customFields[k] = v.slice(0, 200);
      else if (v !== null && v !== undefined) return { ok: false, error: `Maxsus maydon qiymati noto'g'ri: ${k}` };
    }
  }
  return { ok: true, data: { fullName, phone, courseName, branchName, preferredTime, notes, customFields, utm: parseUtm(body) } };
}

export function isValidSlug(slug: unknown): slug is string {
  return typeof slug === 'string' && /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug);
}

// ---------------------------------------------------------------------------
// API kalitlari
// ---------------------------------------------------------------------------

export const API_SCOPES = ['leads:create'] as const;
export type ApiScope = (typeof API_SCOPES)[number];
export const KEY_PREFIX = 'exxo_lk_';
export const DEFAULT_KEY_RATE_PER_MIN = 60;
export const MAX_KEY_RATE_PER_MIN = 600;

export const hashApiKey = (key: string): string => createHash('sha256').update(key).digest('hex');

/** Kalit faqat yaratilganda bir marta ko'rsatiladi; bazada faqat xesh va qisqa prefiks saqlanadi */
export function generateApiKey(): { key: string; prefix: string; hash: string } {
  const key = KEY_PREFIX + randomBytes(24).toString('base64url');
  return { key, prefix: key.slice(0, KEY_PREFIX.length + 6), hash: hashApiKey(key) };
}

/** `Authorization: Bearer <kalit>` dan kalitni ajratadi */
export function parseBearer(header: string | null | undefined): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(String(header ?? '').trim());
  return m && m[1].startsWith(KEY_PREFIX) && m[1].length < 100 ? m[1] : null;
}

export function parseKeyInput(body: Record<string, unknown>): ParseResult<{ name: string; rateLimitPerMin: number }> {
  const name = clean(body.name, 60);
  if (!name) return { ok: false, error: 'Kalit nomini kiriting' };
  let rate = DEFAULT_KEY_RATE_PER_MIN;
  if (body.rateLimitPerMin !== undefined && body.rateLimitPerMin !== null && body.rateLimitPerMin !== '') {
    rate = Number(body.rateLimitPerMin);
    if (!Number.isInteger(rate) || rate < 1 || rate > MAX_KEY_RATE_PER_MIN) {
      return { ok: false, error: `Tezlik chegarasi 1–${MAX_KEY_RATE_PER_MIN} so'rov/daqiqa bo'lishi kerak` };
    }
  }
  return { ok: true, data: { name, rateLimitPerMin: rate } };
}
