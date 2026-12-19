/**
 * Markaz belgilagan qo'shimcha maydonlar (hozircha o'quvchi uchun): ta'rifni va qiymatlarni tekshirish.
 * Ta'rif: `custom_field_defs` jadvali. Qiymatlar: `users.custom_fields` JSON'i ({ [key]: qiymat }).
 * Maydon hech qachon o'chirilmaydi, faqat o'chirib qo'yiladi: eski qiymatlar saqlanadi.
 * Testlar: custom-fields.test.ts.
 */
import { isYmd } from './billing.ts';
import { isCalendarYmd, type Parsed } from './student-profile.ts';

export const CUSTOM_FIELD_TYPES = ['TEXT', 'NUMBER', 'DATE', 'SELECT'] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

export const CUSTOM_FIELD_TYPE_LABELS: Record<CustomFieldType, string> = {
  TEXT: 'Matn',
  NUMBER: 'Raqam',
  DATE: 'Sana',
  SELECT: "Ro'yxatdan tanlash",
};

export const MAX_CUSTOM_FIELDS = 30;
export const MAX_FIELD_OPTIONS = 30;
export const MAX_FIELD_LABEL = 60;
export const MAX_FIELD_OPTION_LEN = 60;
export const MAX_TEXT_VALUE = 200;
const MAX_NUMBER = 1e12;

export interface CustomFieldDefLike {
  key: string;
  label: string;
  type: string;
  options: string[];
  required: boolean;
  isActive: boolean;
}

export type CustomValue = string | number;
export type CustomValues = Record<string, CustomValue>;

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

// ---------------------------------------------------------------------------
// Kalit (key)
// ---------------------------------------------------------------------------

export const FIELD_KEY_RE = /^[a-z][a-z0-9_]{1,29}$/;

/** "Maktab turi" -> "maktab_turi". Apostroflar tashlab yuboriladi ("o'quv" -> "oquv"). */
export function slugifyKey(label: string): string {
  const base = label
    .toLowerCase()
    .replace(/['`\u02bb\u02bc\u2018\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30)
    .replace(/_+$/g, '');
  if (!base) return 'field';
  return /^[a-z]/.test(base) ? base : `f_${base}`.slice(0, 30);
}

/** Band bo'lmagan kalit: "maktab", "maktab_2", "maktab_3"... */
export function uniqueKey(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const suffix = `_${i}`;
    const candidate = `${base.slice(0, 30 - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base.slice(0, 24)}_${Date.now() % 100000}`;
}

// ---------------------------------------------------------------------------
// Ta'rifni tekshirish
// ---------------------------------------------------------------------------

export interface FieldDefInput {
  label: string;
  type: CustomFieldType;
  options: string[];
  required: boolean;
  sortOrder: number;
}

export function parseFieldDef(
  body: Record<string, unknown>,
  opts: { partial: boolean; existingType?: string }
): Parsed<Partial<FieldDefInput>> {
  const data: Partial<FieldDefInput> = {};

  if (body.label !== undefined || !opts.partial) {
    const label = typeof body.label === 'string' ? body.label.replace(/\s+/g, ' ').trim() : '';
    if (label.length < 2) return { ok: false, error: 'Maydon nomini kiriting (kamida 2 belgi)' };
    if (label.length > MAX_FIELD_LABEL) return { ok: false, error: `Maydon nomi ${MAX_FIELD_LABEL} belgidan oshmasin` };
    if (CONTROL_CHARS.test(label)) return { ok: false, error: "Maydon nomida noto'g'ri belgilar bor" };
    data.label = label;
  }

  const type = (body.type ?? opts.existingType ?? 'TEXT') as string;
  if (body.type !== undefined || !opts.partial) {
    if (!(CUSTOM_FIELD_TYPES as readonly string[]).includes(type)) {
      return { ok: false, error: "Maydon turi noto'g'ri" };
    }
    if (opts.existingType && type !== opts.existingType) {
      return { ok: false, error: "Maydon turini o'zgartirib bo'lmaydi (eski qiymatlar buziladi). Yangi maydon yarating" };
    }
    data.type = type as CustomFieldType;
  }

  if (body.options !== undefined || (!opts.partial && type === 'SELECT')) {
    const raw = Array.isArray(body.options)
      ? body.options
      : typeof body.options === 'string'
        ? body.options.split(/[\n,]/)
        : [];
    const options: string[] = [];
    const seen = new Set<string>();
    for (const o of raw) {
      if (typeof o !== 'string') return { ok: false, error: "Variantlar matn bo'lishi kerak" };
      const t = o.replace(/\s+/g, ' ').trim();
      if (!t) continue;
      if (t.length > MAX_FIELD_OPTION_LEN) return { ok: false, error: `Variant ${MAX_FIELD_OPTION_LEN} belgidan oshmasin` };
      const k = t.toLocaleLowerCase('uz');
      if (seen.has(k)) continue;
      seen.add(k);
      options.push(t);
    }
    if (options.length > MAX_FIELD_OPTIONS) {
      return { ok: false, error: `Variantlar soni ${MAX_FIELD_OPTIONS} tadan oshmasin` };
    }
    if (type === 'SELECT' && options.length < 2) {
      return { ok: false, error: "Ro'yxat uchun kamida 2 ta variant kiriting" };
    }
    data.options = type === 'SELECT' ? options : [];
  }

  if (body.required !== undefined) data.required = body.required === true;
  if (body.sortOrder !== undefined) {
    const n = Number(body.sortOrder);
    if (!Number.isInteger(n) || n < 0 || n > 1000) return { ok: false, error: "Tartib raqami noto'g'ri" };
    data.sortOrder = n;
  }
  return { ok: true, data };
}

// ---------------------------------------------------------------------------
// Qiymatlarni tekshirish
// ---------------------------------------------------------------------------

function isEmpty(v: unknown): boolean {
  return v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
}

function parseValue(def: CustomFieldDefLike, raw: unknown): Parsed<CustomValue> {
  switch (def.type) {
    case 'NUMBER': {
      const n =
        typeof raw === 'number' ? raw : Number(String(raw).replace(/\s+/g, '').replace(',', '.'));
      if (!Number.isFinite(n) || Math.abs(n) > MAX_NUMBER) {
        return { ok: false, error: `"${def.label}": raqam kiriting` };
      }
      return { ok: true, data: n };
    }
    case 'DATE':
      if (!isCalendarYmd(raw)) return { ok: false, error: `"${def.label}": sanani to'g'ri kiriting` };
      return { ok: true, data: raw };
    case 'SELECT':
      if (typeof raw !== 'string' || !def.options.includes(raw)) {
        return { ok: false, error: `"${def.label}": ro'yxatdagi variantni tanlang` };
      }
      return { ok: true, data: raw };
    default: {
      if (typeof raw !== 'string' && typeof raw !== 'number') {
        return { ok: false, error: `"${def.label}": matn kiriting` };
      }
      const t = String(raw).replace(/\s+/g, ' ').trim();
      if (CONTROL_CHARS.test(t)) return { ok: false, error: `"${def.label}": noto'g'ri belgilar bor` };
      if (t.length > MAX_TEXT_VALUE) {
        return { ok: false, error: `"${def.label}": ${MAX_TEXT_VALUE} belgidan oshmasin` };
      }
      return { ok: true, data: t };
    }
  }
}

/** Saqlangan JSON'dan faqat to'g'ri tipdagi qiymatlar olinadi */
export function sanitizeStored(current: unknown): CustomValues {
  const out: CustomValues = {};
  if (current && typeof current === 'object' && !Array.isArray(current)) {
    for (const [k, v] of Object.entries(current as Record<string, unknown>)) {
      if (typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v))) out[k] = v;
    }
  }
  return out;
}

/**
 * Yuborilgan qiymatlarni mavjud qiymatlarga qo'shadi.
 * - `update`: faqat yuborilgan kalitlar tekshiriladi; majburiy maydonni bo'shatib bo'lmaydi, lekin
 *   keyin majburiy qilingan maydon bo'sh turgan eski o'quvchi tahrirlanishiga xalaqit bermaydi.
 * - `create`: barcha faol majburiy maydonlar to'ldirilgan bo'lishi kerak.
 * - Faolsiz maydonga yuborilgan qiymat e'tiborga olinmaydi; ta'rifi yo'q kalit xato.
 * - Bo'sh qiymat kalitni o'chiradi.
 */
export function validateCustomValues(
  defs: readonly CustomFieldDefLike[],
  submitted: unknown,
  current: unknown,
  mode: 'create' | 'update'
): Parsed<CustomValues> {
  if (submitted !== undefined && submitted !== null && (typeof submitted !== 'object' || Array.isArray(submitted))) {
    return { ok: false, error: "Qo'shimcha maydonlar noto'g'ri formatda" };
  }
  const values = sanitizeStored(current);
  const byKey = new Map(defs.map((d) => [d.key, d]));

  for (const [key, raw] of Object.entries((submitted ?? {}) as Record<string, unknown>)) {
    const def = byKey.get(key);
    if (!def) return { ok: false, error: `Noma'lum qo'shimcha maydon: ${key.slice(0, 40)}` };
    if (!def.isActive) continue;
    if (isEmpty(raw)) {
      if (def.required) return { ok: false, error: `"${def.label}" majburiy maydon` };
      delete values[key];
      continue;
    }
    const r = parseValue(def, raw);
    if (!r.ok) return r;
    values[key] = r.data;
  }

  if (mode === 'create') {
    for (const def of defs) {
      if (def.isActive && def.required && values[def.key] === undefined) {
        return { ok: false, error: `"${def.label}" majburiy maydon` };
      }
    }
  }
  return { ok: true, data: values };
}

/** Ko'rsatish uchun: SANA "YYYY-MM-DD" -> "DD.MM.YYYY", qolganlari matn */
export function displayCustomValue(def: Pick<CustomFieldDefLike, 'type'>, value: CustomValue | undefined): string {
  if (value === undefined || value === null || value === '') return '';
  if (def.type === 'DATE' && typeof value === 'string' && isYmd(value)) {
    const [y, m, d] = value.split('-');
    return `${d}.${m}.${y}`;
  }
  return String(value);
}
