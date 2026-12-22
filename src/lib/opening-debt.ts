/**
 * Eski (boshlang'ich) qarzlar: markaz EXXO CRM'ga o'tganda o'quvchilarning avvalgi qarzini kiritish.
 * Eski qarz oddiy hisob (Charge) bo'lib saqlanadi: kind = OPENING, guruhsiz. To'lovlar uni boshqa
 * hisoblar kabi yopadi. Bu fayl sof (DB'siz) mantiq: summa/sana o'qish, CSV o'qish va Excel
 * qatorlarini o'quvchilarga moslash. DB qismi: src/lib/billing-service.ts (createOpeningDebts).
 */

export const OPENING_KIND = 'OPENING';
export const OPENING_DEFAULT_COMMENT = 'Eski qarz';
export const MAX_OPENING_DEBT = 2_000_000_000;

/** Shablon ustunlari (yuklab olinadigan Excel faylda shu tartibda) */
export const OPENING_TEMPLATE_HEADERS = [
  'ID',
  'Ism-familiya',
  'Telefon',
  'Qarz summasi',
  'Sana (KK.OO.YYYY)',
  'Izoh',
] as const;

/** Ustun nomlarining muqobil yozilishlari (kichik harfda) */
const COLS = {
  code: ['id', "o'quvchi id", 'oquvchi id', 'student id', 'kod'],
  name: ['ism-familiya', 'ism familiya', 'fio', 'f.i.o', 'ism', 'full name', 'fullname', "o'quvchi", 'oquvchi'],
  phone: ['telefon', 'tel', 'phone', 'telefon raqami'],
  amount: ['qarz summasi', 'qarz', 'summa', 'amount', 'debt'],
  date: ['sana', 'date', 'qarz sanasi'],
  note: ['izoh', 'note', 'comment', 'notes'],
};

/** Ustunni nomi yoki "nom (izoh)" ko'rinishidagi sarlavha bo'yicha topish */
export function col(row: Record<string, string>, aliases: string[]): string {
  const keys = Object.keys(row);
  for (const alias of aliases) {
    for (const k of keys) {
      const key = k.trim().toLowerCase();
      if (key === alias || key.startsWith(alias + ' (') || key.startsWith(alias + '(')) {
        const v = (row[k] ?? '').trim();
        if (v) return v;
      }
    }
  }
  return '';
}

/**
 * Qarz summasini o'qish: "1 200 000", "1,200,000", "1.200.000", "1200000 so'm", "-500000".
 * Minus belgisi e'tiborga olinmaydi (ba'zi markazlar qarzni manfiy yozadi). Butun so'mga
 * yaxlitlanadi. Noto'g'ri yoki 0 bo'lsa null.
 */
export function parseDebtAmount(input: unknown): number | null {
  let s = String(input ?? '')
    .replace(/[\s\u00a0\u202f]/g, '')
    .replace(/(so['ʻ’‘`]?m|сум|sum|uzs)$/i, '')
    .replace(/^[-−–]/, '');
  if (!s) return null;
  if (/^\d{1,3}([,.]\d{3})+$/.test(s)) {
    s = s.replace(/[,.]/g, '');
  } else if (/^\d{1,3}(,\d{3})+\.\d+$/.test(s)) {
    s = s.replace(/,/g, '');
  } else {
    s = s.replace(',', '.');
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Math.round(Number(s));
  if (!Number.isFinite(n) || n <= 0 || n > MAX_OPENING_DEBT) return null;
  return n;
}

const pad = (n: number) => String(n).padStart(2, '0');

function validYmd(y: number, m: number, d: number): string | null {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/**
 * Sanani o'qish: YYYY-MM-DD, KK.OO.YYYY, KK/OO/YYYY, KK-OO-YYYY.
 * Bo'sh bo'lsa bugungi sana. Kelajakdagi yoki noto'g'ri sana uchun { error }.
 */
export function parseDebtDate(input: unknown, today: string): { value: string } | { error: string } {
  const s = String(input ?? '').trim();
  if (!s) return { value: today };
  let ymd: string | null = null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) ymd = validYmd(+m[1], +m[2], +m[3]);
  else if ((m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/))) ymd = validYmd(+m[3], +m[2], +m[1]);
  if (!ymd) return { error: `Sana noto'g'ri: "${s.slice(0, 20)}" (masalan 01.09.2026)` };
  if (ymd > today) return { error: "Sana kelajakda bo'lmasin" };
  return { value: ymd };
}

/** CSV matnini { ustun_kichik_harfda: qiymat } qatorlariga aylantirish (; , yoki tab ajratgich) */
export function parseCsvRows(text: string, maxRows = 2000): Record<string, string>[] {
  const clean = text.replace(/^\ufeff/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
  const delim = [';', '\t', ','].reduce(
    (best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best),
    ','
  );

  const records: string[][] = [];
  let field = '';
  let rec: string[] = [];
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field === '') quoted = true;
    else if (ch === delim) {
      rec.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      rec.push(field);
      records.push(rec);
      rec = [];
      field = '';
      if (records.length > maxRows) break;
    } else field += ch;
  }
  if (field !== '' || rec.length) {
    rec.push(field);
    records.push(rec);
  }
  const [header, ...body] = records;
  if (!header) return [];
  const keys = header.map((h) => h.trim().toLowerCase());
  const out: Record<string, string>[] = [];
  for (const r of body) {
    if (out.length >= maxRows) break;
    const obj: Record<string, string> = Object.create(null);
    let has = false;
    keys.forEach((k, idx) => {
      if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') return;
      const v = (r[idx] ?? '').trim();
      if (v) has = true;
      obj[k] = v;
    });
    if (has) out.push(obj);
  }
  return out;
}

/** Ismni solishtirish uchun: kichik harf, bitta bo'shliq, tutuq belgilari bir xil */
export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[ʻʼ’‘`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Telefonning oxirgi 9 raqami (operator kodi + raqam) */
export function phoneTail(p: string | null | undefined): string {
  return String(p ?? '').replace(/\D/g, '').slice(-9);
}

export interface OpeningStudent {
  id: string;
  fullName: string;
  phone: string | null;
  studentCode?: string | null;
}

export interface OpeningPreviewRow {
  /** Excel fayldagi qator raqami (sarlavha 1-qator) */
  line: number;
  name: string;
  phone: string;
  amount: number | null;
  date: string | null;
  note: string | null;
  studentId: string | null;
  studentName: string | null;
  error: string | null;
  warning: string | null;
}

export interface OpeningPreview {
  rows: OpeningPreviewRow[];
  validCount: number;
  errorCount: number;
  validTotal: number;
}

/**
 * Fayl qatorlarini markaz o'quvchilariga moslash va tekshirish (saqlamaydi).
 * Moslash: telefon bo'yicha (oxirgi 9 raqam), telefon bo'lmasa to'liq ism bo'yicha (faqat
 * bittasi mos kelsa). existing: o'quvchida allaqachon bor faol eski qarz summalari.
 */
export function buildOpeningPreview(
  rows: Record<string, string>[],
  students: OpeningStudent[],
  opts: { today: string; existing?: Map<string, number[]> }
): OpeningPreview {
  const byPhone = new Map<string, OpeningStudent[]>();
  const byName = new Map<string, OpeningStudent[]>();
  const byCode = new Map<string, OpeningStudent>();
  for (const s of students) {
    if (s.studentCode) byCode.set(s.studentCode.toUpperCase(), s);
    const t = phoneTail(s.phone);
    if (t.length === 9) byPhone.set(t, [...(byPhone.get(t) ?? []), s]);
    const n = normalizeName(s.fullName);
    if (n) byName.set(n, [...(byName.get(n) ?? []), s]);
  }
  const seen = new Map<string, number>();
  const out: OpeningPreviewRow[] = [];

  rows.forEach((row, i) => {
    const line = i + 2;
    const code = col(row, COLS.code).toUpperCase().replace(/[\s-]+/g, '');
    const name = col(row, COLS.name);
    const phone = col(row, COLS.phone);
    const rawAmount = col(row, COLS.amount);
    const rawNote = col(row, COLS.note);
    const r: OpeningPreviewRow = {
      line,
      name,
      phone,
      amount: parseDebtAmount(rawAmount),
      date: null,
      note: rawNote ? rawNote.slice(0, 500) : null,
      studentId: null,
      studentName: null,
      error: null,
      warning: null,
    };
    out.push(r);
    const fail = (msg: string) => {
      r.error = msg;
    };

    if (!code && !name && !phone) return fail('ID, ism-familiya yoki telefon yozilmagan');
    if (!rawAmount) return fail('Qarz summasi yozilmagan');
    if (r.amount === null) return fail(`Qarz summasi noto'g'ri: "${rawAmount.slice(0, 20)}"`);
    const d = parseDebtDate(col(row, COLS.date), opts.today);
    if ('error' in d) return fail(d.error);
    r.date = d.value;

    let match: OpeningStudent | null = null;
    if (code) {
      const found = byCode.get(code);
      if (!found) return fail(`Bu ID bilan o'quvchi topilmadi: ${code.slice(0, 12)}`);
      match = found;
      if (phone && phoneTail(phone) !== phoneTail(match.phone)) {
        r.warning = `ID bo'yicha topildi, telefoni boshqacha: ${match.fullName}`;
      } else if (name && normalizeName(name) !== normalizeName(match.fullName)) {
        r.warning = `Tizimda ismi boshqacha: ${match.fullName}`;
      }
    } else if (phone) {
      const t = phoneTail(phone);
      if (t.length !== 9) return fail(`Telefon raqami noto'g'ri: "${phone.slice(0, 20)}"`);
      const found = byPhone.get(t) ?? [];
      if (found.length === 0) return fail("Bu telefon bilan o'quvchi topilmadi");
      if (found.length > 1) return fail("Bu telefon bir nechta o'quvchida bor");
      match = found[0];
      if (name && normalizeName(name) !== normalizeName(match.fullName)) {
        r.warning = `Tizimda ismi boshqacha: ${match.fullName}`;
      }
    } else {
      const found = byName.get(normalizeName(name)) ?? [];
      if (found.length === 0) return fail("Bu ism bilan o'quvchi topilmadi. Telefonini yozing");
      if (found.length > 1) return fail(`Bu ism bilan ${found.length} ta o'quvchi bor. Telefonini yozing`);
      match = found[0];
    }
    r.studentId = match.id;
    r.studentName = match.fullName;

    const prev = seen.get(match.id);
    if (prev !== undefined) return fail(`Bu o'quvchi faylda ${prev}-qatorda ham bor`);
    seen.set(match.id, line);

    const existing = opts.existing?.get(match.id) ?? [];
    if (existing.includes(r.amount)) {
      return fail("Bu o'quvchiga shu summadagi eski qarz allaqachon kiritilgan");
    }
    if (existing.length > 0) {
      const w = `Oldin ham eski qarz kiritilgan: ${existing.map((a) => a.toLocaleString('ru-RU')).join(', ')} so'm`;
      r.warning = r.warning ? `${r.warning}. ${w}` : w;
    }
  });

  const valid = out.filter((r) => !r.error);
  return {
    rows: out,
    validCount: valid.length,
    errorCount: out.length - valid.length,
    validTotal: valid.reduce((s, r) => s + (r.amount ?? 0), 0),
  };
}
