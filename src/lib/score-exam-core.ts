/**
 * Phase 11 — Ko'p mezonli (oflayn) imtihonlar: sof mantiq, bazasiz. Testlar: score-exam-core.test.ts.
 *
 * Mavjud onlayn avto-baholanadigan testlar (`exam.ts`, `quiz.ts`) va uy vazifalari bu modulga bog'liq emas.
 * Imtihon mezonlardan iborat (masalan IELTS: Listening/Reading/Writing/Speaking), har mezonda maksimal ball va vazn bor.
 * Natija foizi = Σ(ball/maks × vazn) / Σvazn × 100 (barcha mezonlar kiritilgandagina; aks holda "to'liq emas").
 */
import { isYmd } from './group-schedule.ts';

export const MAX_CRITERIA = 12;
export const MAX_POINTS = 1000;
export const MAX_WEIGHT = 100;

export type Parsed<T> = { ok: true; data: T } | { ok: false; error: string };

export interface CriterionInput {
  name: string;
  maxPoints: number;
  weight: number;
}
export interface ExamInput {
  title: string;
  examDate: string;
  groupId: string | null;
  passingPercent: number;
  notes: string | null;
  criteria: CriterionInput[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Son (yoki vergulli satr) ni o'qiydi; bo'sh → null (kiritilmagan) */
export function parseNumber(v: unknown): Parsed<number | null> {
  if (v === null || v === undefined || v === '') return { ok: true, data: null };
  const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.'));
  if (!Number.isFinite(n)) return { ok: false, error: "Son noto'g'ri" };
  return { ok: true, data: round2(n) };
}

export function parseCriteria(raw: unknown): Parsed<CriterionInput[]> {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: 'Kamida bitta mezon kerak' };
  if (raw.length > MAX_CRITERIA) return { ok: false, error: `Mezonlar ${MAX_CRITERIA} tadan oshmasin` };
  const out: CriterionInput[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const r = (item ?? {}) as Record<string, unknown>;
    const name = typeof r.name === 'string' ? r.name.trim() : '';
    if (!name || name.length > 60) return { ok: false, error: "Mezon nomi 1–60 belgi bo'lsin" };
    const key = name.toLowerCase();
    if (seen.has(key)) return { ok: false, error: `Mezon nomi takrorlangan: ${name}` };
    seen.add(key);
    const max = parseNumber(r.maxPoints);
    if (!max.ok || max.data === null || max.data <= 0 || max.data > MAX_POINTS) {
      return { ok: false, error: `"${name}": maksimal ball 0 dan katta va ${MAX_POINTS} dan oshmasin` };
    }
    const w = r.weight === undefined || r.weight === null || r.weight === '' ? { ok: true as const, data: 1 } : parseNumber(r.weight);
    if (!w.ok || w.data === null || w.data <= 0 || w.data > MAX_WEIGHT) {
      return { ok: false, error: `"${name}": vazn 0 dan katta va ${MAX_WEIGHT} dan oshmasin` };
    }
    out.push({ name, maxPoints: max.data, weight: w.data });
  }
  return { ok: true, data: out };
}

export function parseExamInput(body: unknown): Parsed<ExamInput> {
  const b = (body ?? {}) as Record<string, unknown>;
  const title = typeof b.title === 'string' ? b.title.trim() : '';
  if (!title || title.length > 120) return { ok: false, error: "Imtihon nomi 1–120 belgi bo'lsin" };
  if (!isYmd(b.examDate)) return { ok: false, error: "Imtihon sanasi noto'g'ri (YYYY-MM-DD)" };
  const groupId = typeof b.groupId === 'string' && b.groupId ? b.groupId : null;
  const pp = b.passingPercent === undefined || b.passingPercent === null || b.passingPercent === '' ? { ok: true as const, data: 50 } : parseNumber(b.passingPercent);
  if (!pp.ok || pp.data === null || pp.data < 0 || pp.data > 100) return { ok: false, error: "O'tish bali 0–100% oralig'ida bo'lsin" };
  const notes = typeof b.notes === 'string' && b.notes.trim() ? b.notes.trim().slice(0, 1000) : null;
  const c = parseCriteria(b.criteria);
  if (!c.ok) return c;
  return { ok: true, data: { title, examDate: b.examDate, groupId, passingPercent: pp.data, notes, criteria: c.data } };
}

export interface CriterionRef {
  id: string;
  maxPoints: number;
  weight: number;
}
export type ScoreMap = Record<string, number | null | undefined>;

/** Bitta ball kiritishni tekshiradi: 0..maks */
export function validateScore(value: unknown, max: number): Parsed<number | null> {
  const p = parseNumber(value);
  if (!p.ok) return p;
  if (p.data === null) return p;
  if (p.data < 0 || p.data > max) return { ok: false, error: `Ball 0 dan ${max} gacha bo'lsin` };
  return p;
}

export type ResultStatus = 'INCOMPLETE' | 'PASSED' | 'FAILED';
export interface ComputedResult {
  entered: number;
  total: number;
  totalMax: number;
  percent: number | null;
  status: ResultStatus;
}

export function computeResult(criteria: CriterionRef[], scores: ScoreMap, passingPercent: number): ComputedResult {
  let entered = 0;
  let total = 0;
  let weighted = 0;
  let weightSum = 0;
  let totalMax = 0;
  for (const c of criteria) {
    totalMax += c.maxPoints;
    weightSum += c.weight;
    const s = scores[c.id];
    if (typeof s === 'number') {
      entered++;
      total += s;
      weighted += (s / c.maxPoints) * c.weight;
    }
  }
  const complete = criteria.length > 0 && entered === criteria.length;
  const percent = complete && weightSum > 0 ? round1((weighted / weightSum) * 100) : null;
  return {
    entered,
    total: round2(total),
    totalMax: round2(totalMax),
    percent,
    status: percent === null ? 'INCOMPLETE' : percent >= passingPercent ? 'PASSED' : 'FAILED',
  };
}

/** Raqobat reytingi (1, 2, 2, 4): faqat to'liq natijalar tartiblanadi, qolganlarda null */
export function rankResults<T extends { percent: number | null }>(rows: T[]): (T & { rank: number | null })[] {
  const sorted = rows
    .map((r, i) => ({ r, i }))
    .filter((x) => x.r.percent !== null)
    .sort((a, b) => (b.r.percent as number) - (a.r.percent as number) || a.i - b.i);
  const rankOf = new Map<number, number>();
  sorted.forEach((x, idx) => {
    const prev = sorted[idx - 1];
    rankOf.set(x.i, prev && prev.r.percent === x.r.percent ? (rankOf.get(prev.i) as number) : idx + 1);
  });
  return rows.map((r, i) => ({ ...r, rank: rankOf.get(i) ?? null }));
}

export interface ExamStats {
  students: number;
  complete: number;
  incomplete: number;
  passed: number;
  failed: number;
  average: number | null;
  highest: number | null;
  lowest: number | null;
  passRate: number | null;
  perCriterion: { id: string; average: number | null; entered: number }[];
}

export function examStats(
  criteria: CriterionRef[],
  rows: { percent: number | null; status: ResultStatus; scores: ScoreMap }[]
): ExamStats {
  const done = rows.filter((r) => r.percent !== null);
  const pcts = done.map((r) => r.percent as number);
  const passed = rows.filter((r) => r.status === 'PASSED').length;
  return {
    students: rows.length,
    complete: done.length,
    incomplete: rows.length - done.length,
    passed,
    failed: rows.filter((r) => r.status === 'FAILED').length,
    average: pcts.length ? round1(pcts.reduce((s, x) => s + x, 0) / pcts.length) : null,
    highest: pcts.length ? Math.max(...pcts) : null,
    lowest: pcts.length ? Math.min(...pcts) : null,
    passRate: done.length ? round1((passed / done.length) * 100) : null,
    perCriterion: criteria.map((c) => {
      const vals = rows.map((r) => r.scores[c.id]).filter((v): v is number => typeof v === 'number');
      return {
        id: c.id,
        entered: vals.length,
        average: vals.length ? round1((vals.reduce((s, x) => s + x, 0) / vals.length / c.maxPoints) * 100) : null,
      };
    }),
  };
}

export const STATUS_LABELS: Record<ResultStatus, string> = {
  INCOMPLETE: "To'liq emas",
  PASSED: "O'tdi",
  FAILED: "O'tmadi",
};

// ---------------------------------------------------------------------------
// Excel import/eksport
// ---------------------------------------------------------------------------

export const ID_COLUMNS = ['id', "o'quvchi id", 'kod', 'student id', 'studentcode'];
export const NAME_COLUMNS = ['ism', "o'quvchi", 'ism familiya', 'fullname', 'name'];

export interface ImportRow {
  line: number;
  studentCode: string;
  name: string;
  scores: Record<string, string>; // mezon nomi (kichik harf) → xom qiymat
}

/** `parseExcelRows` natijasini (kichik harfli ustunlar) mezonlar bo'yicha ajratadi */
export function toImportRows(rows: Record<string, string>[], criteria: { name: string }[]): ImportRow[] {
  const pick = (row: Record<string, string>, keys: string[]) => {
    for (const k of keys) if (row[k]) return row[k];
    return '';
  };
  return rows.map((row, i) => {
    const scores: Record<string, string> = {};
    for (const c of criteria) {
      const v = row[c.name.toLowerCase()];
      if (v !== undefined) scores[c.name.toLowerCase()] = v;
    }
    return { line: i + 2, studentCode: pick(row, ID_COLUMNS).trim(), name: pick(row, NAME_COLUMNS).trim(), scores };
  });
}

/** Ota-onaga yuboriladigan xabar matni (HTML'siz oddiy matn; Telegram uchun chaqiruvchi escape qiladi) */
export function resultMessage(p: {
  studentName: string;
  examTitle: string;
  examDate: string;
  percent: number;
  status: ResultStatus;
  passingPercent: number;
  rank: number | null;
  participants: number;
}): string {
  const lines = [
    `📝 Imtihon natijasi`,
    `O'quvchi: ${p.studentName}`,
    `Imtihon: ${p.examTitle} (${p.examDate})`,
    `Natija: ${p.percent}% — ${STATUS_LABELS[p.status]} (o'tish bali ${p.passingPercent}%)`,
  ];
  if (p.rank !== null) lines.push(`Reyting: ${p.rank} / ${p.participants}`);
  return lines.join('\n');
}
