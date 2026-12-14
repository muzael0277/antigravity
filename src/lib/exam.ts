/**
 * Onlayn test (imtihon) mantiqi: sof funksiyalar, bazaga murojaat yo'q.
 * DB qismi `src/lib/exam-service.ts` da. Testlari `src/lib/exam.test.ts` (`npm test`).
 *
 * Savol turlari:
 * - SINGLE      bitta to'g'ri variant (eski A-D savollar ham shu tur)
 * - MULTIPLE    bir nechta to'g'ri variant
 * - TRUE_FALSE  to'g'ri / noto'g'ri
 * - SHORT       qisqa javob (bir nechta qabul qilinadigan javob)
 * - FILL_BLANK  matndagi bo'sh joylar: `{{javob1|javob2}}` belgisi bilan yoziladi
 * - MATCHING    juftlash (o'ng tomon aralashtirib ko'rsatiladi)
 *
 * Ball qoidasi (hammasi serverda, mijozdan kelgan ballga ishonilmaydi):
 * - SINGLE, TRUE_FALSE, SHORT: to'liq ball yoki 0.
 * - MULTIPLE: ball × max(0, (to'g'ri tanlanganlar − noto'g'ri tanlanganlar) / to'g'ri variantlar soni).
 *   To'liq to'g'ri faqat tanlangan to'plam to'g'ri to'plamga aynan teng bo'lsa.
 * - MATCHING: ball × to'g'ri juftlar / jami juftlar.
 * - FILL_BLANK: ball × to'g'ri to'ldirilgan joylar / jami joylar.
 * - Olingan ball 2 xonagacha yaxlitlanadi, foiz 1 xonagacha.
 *
 * Matnli javoblarni solishtirish (`normalizeAnswerText`): katta-kichik harf, chetdagi va
 * ortiqcha bo'sh joylar, apostrof turlari (o‘, oʻ, o', o`) farqi e'tiborsiz.
 */

export const QUESTION_KINDS = [
  'SINGLE',
  'MULTIPLE',
  'TRUE_FALSE',
  'SHORT',
  'FILL_BLANK',
  'MATCHING',
] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export const SECTION_KINDS = ['PLAIN', 'LISTENING', 'READING'] as const;
export type SectionKind = (typeof SECTION_KINDS)[number];

export const LIMITS = {
  textMax: 5000,
  optionMax: 1000,
  optionsMax: 10,
  pairsMax: 20,
  blanksMax: 30,
  acceptedMax: 20,
  pointsMax: 100,
  questionsMax: 300,
  sectionsMax: 20,
  passageMax: 30000,
  answerTextMax: 500,
  timeLimitMaxMin: 600,
  attemptsMax: 100,
} as const;

/** Vaqt tugaganidan keyin tarmoq kechikishi uchun qo'shimcha muhlat */
export const SUBMIT_GRACE_MS = 30_000;

export interface ChoiceOption {
  id: string;
  text: string;
}

export interface MatchPair {
  id: string;
  left: string;
  right: string;
}

/** Savolning server tomonidagi to'liq ma'lumoti (to'g'ri javoblar bilan) */
export interface QuestionPayload {
  options?: ChoiceOption[];
  correct?: string[];
  answer?: boolean;
  accepted?: string[];
  blanks?: string[][];
  pairs?: MatchPair[];
}

export interface ExamQuestion {
  id: string;
  kind: QuestionKind;
  text: string;
  points: number;
  payload: QuestionPayload;
  explanation?: string | null;
  sectionId?: string | null;
  hasImage?: boolean;
}

export interface ExamSection {
  id: string;
  kind: SectionKind;
  title: string | null;
  passage: string | null;
  audioUrl: string | null;
  hasAudio: boolean;
}

/**
 * Javob qiymati (savol turiga qarab):
 * SINGLE: variant id; MULTIPLE: variant id'lar; TRUE_FALSE: boolean; SHORT: matn;
 * FILL_BLANK: har bir bo'sh joy uchun matn; MATCHING: { chapJuftId: o'ngJuftId }.
 */
export type AnswerValue = string | string[] | boolean | Record<string, string> | null;
export type Answers = Record<string, AnswerValue>;

// ---------------------------------------------------------------------------
// Matnni normallashtirish
// ---------------------------------------------------------------------------

export function normalizeAnswerText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[‘’ʻʼ`´]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesAccepted(input: unknown, accepted: string[]): boolean {
  const v = normalizeAnswerText(input);
  if (!v) return false;
  return accepted.some((a) => normalizeAnswerText(a) === v);
}

/** Bir qatorda yoki satrlarda yozilgan qabul qilinadigan javoblar ro'yxati */
export function splitAccepted(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw.map((x) => String(x ?? '')) : String(raw ?? '').split(/[\n|]/);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const t = item.trim().slice(0, LIMITS.optionMax);
    const key = normalizeAnswerText(t);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Bo'sh joyli matn: "Paris is the {{capital}} of {{France|Fransiya}}."
// ---------------------------------------------------------------------------

export type BlankSegment = string | { blank: number };

const BLANK_RE = /\{\{([^{}]*)\}\}/g;

export function parseBlanks(text: string): { segments: BlankSegment[]; blanks: string[][] } {
  const segments: BlankSegment[] = [];
  const blanks: string[][] = [];
  let last = 0;
  for (const m of text.matchAll(BLANK_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) segments.push(text.slice(last, idx));
    segments.push({ blank: blanks.length });
    blanks.push(splitAccepted(m[1].split('|')));
    last = idx + m[0].length;
  }
  if (last < text.length) segments.push(text.slice(last));
  return { segments, blanks };
}

/** Bo'sh joylarni "____" bilan almashtirilgan matn (ro'yxatlar uchun) */
export function blankDisplayText(text: string): string {
  return text.replace(BLANK_RE, '____');
}

// ---------------------------------------------------------------------------
// Konstruktor ma'lumotini tekshirish
// ---------------------------------------------------------------------------

export interface QuestionInput {
  kind: QuestionKind;
  text: string;
  points: number;
  payload: QuestionPayload;
  explanation: string | null;
}

export type ValidateResult<T> = { ok: true; value: T } | { ok: false; error: string };

const OPTION_IDS = 'ABCDEFGHIJ'.split('');

function clampPoints(raw: unknown): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, LIMITS.pointsMax);
}

/** Bitta savolni tekshiradi va saqlash shakliga keltiradi. `n` xabarlar uchun tartib raqami. */
export function normalizeQuestionInput(raw: unknown, n: number): ValidateResult<QuestionInput> {
  const q = (raw ?? {}) as Record<string, unknown>;
  const kind = String(q.kind ?? 'SINGLE').toUpperCase() as QuestionKind;
  if (!QUESTION_KINDS.includes(kind)) {
    return { ok: false, error: `${n}-savol: noma'lum savol turi` };
  }
  const text = String(q.text ?? '').trim().slice(0, LIMITS.textMax);
  if (!text) return { ok: false, error: `${n}-savol: savol matnini kiriting` };
  const points = clampPoints(q.points ?? 1);
  const explanation = String(q.explanation ?? '').trim().slice(0, LIMITS.textMax) || null;
  const base = { kind, text, points, explanation };

  if (kind === 'SINGLE' || kind === 'MULTIPLE') {
    const rawOptions = Array.isArray(q.options) ? q.options : [];
    const options: ChoiceOption[] = [];
    const correct: string[] = [];
    const seen = new Set<string>();
    for (const o of rawOptions) {
      const obj = (o ?? {}) as Record<string, unknown>;
      const t = String(obj.text ?? '').trim().slice(0, LIMITS.optionMax);
      if (!t) continue;
      const key = normalizeAnswerText(t);
      if (seen.has(key)) return { ok: false, error: `${n}-savol: bir xil variant ikki marta yozilgan ("${t}")` };
      seen.add(key);
      if (options.length >= LIMITS.optionsMax) {
        return { ok: false, error: `${n}-savol: ko'pi bilan ${LIMITS.optionsMax} ta variant` };
      }
      const id = OPTION_IDS[options.length];
      options.push({ id, text: t });
      if (obj.correct === true) correct.push(id);
    }
    if (options.length < 2) return { ok: false, error: `${n}-savol: kamida 2 ta variant kiriting` };
    if (kind === 'SINGLE' && correct.length !== 1) {
      return { ok: false, error: `${n}-savol: bitta to'g'ri variantni belgilang` };
    }
    if (kind === 'MULTIPLE' && correct.length < 1) {
      return { ok: false, error: `${n}-savol: kamida bitta to'g'ri variantni belgilang` };
    }
    return { ok: true, value: { ...base, payload: { options, correct } } };
  }

  if (kind === 'TRUE_FALSE') {
    if (typeof q.answer !== 'boolean') {
      return { ok: false, error: `${n}-savol: "To'g'ri" yoki "Noto'g'ri" javobni belgilang` };
    }
    return { ok: true, value: { ...base, payload: { answer: q.answer } } };
  }

  if (kind === 'SHORT') {
    const accepted = splitAccepted(q.accepted).slice(0, LIMITS.acceptedMax);
    if (accepted.length === 0) {
      return { ok: false, error: `${n}-savol: kamida bitta qabul qilinadigan javob kiriting` };
    }
    return { ok: true, value: { ...base, payload: { accepted } } };
  }

  if (kind === 'FILL_BLANK') {
    const { blanks } = parseBlanks(text);
    if (blanks.length === 0) {
      return {
        ok: false,
        error: `${n}-savol: matnda bo'sh joyni {{javob}} ko'rinishida belgilang`,
      };
    }
    if (blanks.length > LIMITS.blanksMax) {
      return { ok: false, error: `${n}-savol: ko'pi bilan ${LIMITS.blanksMax} ta bo'sh joy` };
    }
    if (blanks.some((b) => b.length === 0)) {
      return { ok: false, error: `${n}-savol: har bir {{ }} ichida javob bo'lishi kerak` };
    }
    return { ok: true, value: { ...base, payload: { blanks } } };
  }

  // MATCHING
  const rawPairs = Array.isArray(q.pairs) ? q.pairs : [];
  const pairs: MatchPair[] = [];
  const seenLeft = new Set<string>();
  for (const p of rawPairs) {
    const obj = (p ?? {}) as Record<string, unknown>;
    const left = String(obj.left ?? '').trim().slice(0, LIMITS.optionMax);
    const right = String(obj.right ?? '').trim().slice(0, LIMITS.optionMax);
    if (!left && !right) continue;
    if (!left || !right) return { ok: false, error: `${n}-savol: har bir juftning ikki tomonini to'ldiring` };
    const key = normalizeAnswerText(left);
    if (seenLeft.has(key)) return { ok: false, error: `${n}-savol: chap tomonda takror: "${left}"` };
    seenLeft.add(key);
    if (pairs.length >= LIMITS.pairsMax) {
      return { ok: false, error: `${n}-savol: ko'pi bilan ${LIMITS.pairsMax} ta juft` };
    }
    pairs.push({ id: `p${pairs.length + 1}`, left, right });
  }
  if (pairs.length < 2) return { ok: false, error: `${n}-savol: kamida 2 ta juft kiriting` };
  return { ok: true, value: { ...base, payload: { pairs } } };
}

export interface ExamSettings {
  timeLimitMin: number | null;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  attemptsAllowed: number;
  passPercent: number | null;
  showScore: boolean;
  showAnswers: boolean;
  availableFrom: Date | null;
  availableTo: Date | null;
}

function parseDate(raw: unknown): Date | null | 'invalid' {
  if (raw === null || raw === undefined || raw === '') return null;
  const d = new Date(String(raw));
  return Number.isNaN(d.getTime()) ? 'invalid' : d;
}

export function normalizeSettings(raw: unknown): ValidateResult<ExamSettings> {
  const s = (raw ?? {}) as Record<string, unknown>;
  const tl = Math.round(Number(s.timeLimitMin ?? 0));
  const timeLimitMin = Number.isFinite(tl) && tl > 0 ? Math.min(tl, LIMITS.timeLimitMaxMin) : null;
  const at = Math.round(Number(s.attemptsAllowed ?? 1));
  const attemptsAllowed = Number.isFinite(at) && at >= 0 ? Math.min(at, LIMITS.attemptsMax) : 1;
  let passPercent: number | null = null;
  if (s.passPercent !== null && s.passPercent !== undefined && s.passPercent !== '') {
    const pp = Math.round(Number(s.passPercent));
    if (!Number.isFinite(pp) || pp < 0 || pp > 100) {
      return { ok: false, error: "O'tish foizi 0 dan 100 gacha bo'lishi kerak" };
    }
    passPercent = pp;
  }
  const from = parseDate(s.availableFrom);
  const to = parseDate(s.availableTo);
  if (from === 'invalid' || to === 'invalid') return { ok: false, error: "Sana noto'g'ri" };
  if (from && to && from.getTime() >= to.getTime()) {
    return { ok: false, error: "Tugash vaqti boshlanish vaqtidan keyin bo'lishi kerak" };
  }
  return {
    ok: true,
    value: {
      timeLimitMin,
      shuffleQuestions: s.shuffleQuestions === true,
      shuffleOptions: s.shuffleOptions === true,
      attemptsAllowed,
      passPercent,
      showScore: s.showScore !== false,
      showAnswers: s.showAnswers !== false,
      availableFrom: from,
      availableTo: to,
    },
  };
}

// ---------------------------------------------------------------------------
// Bazadagi qatordan savol (eski A-D savollar ham)
// ---------------------------------------------------------------------------

export interface QuestionRowLike {
  id: string;
  kind?: string | null;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: string;
  payloadJson?: string | null;
  points?: number | null;
  explanation?: string | null;
  sectionId?: string | null;
  imagePath?: string | null;
}

export function questionFromRow(row: QuestionRowLike): ExamQuestion {
  const kind = (QUESTION_KINDS as readonly string[]).includes(String(row.kind))
    ? (row.kind as QuestionKind)
    : 'SINGLE';
  let payload: QuestionPayload | null = null;
  if (row.payloadJson) {
    try {
      payload = JSON.parse(row.payloadJson) as QuestionPayload;
    } catch {
      payload = null;
    }
  }
  if (!payload) {
    // Eski A-D savol: "-" bo'sh variant hisoblanadi
    const options = (['A', 'B', 'C', 'D'] as const)
      .map((id) => ({ id, text: row[`option${id}`] }))
      .filter((o) => o.text && o.text !== '-');
    payload = { options, correct: [String(row.correctOption || '').toUpperCase()] };
  }
  return {
    id: row.id,
    kind: row.payloadJson ? kind : 'SINGLE',
    text: row.questionText,
    points: row.points && row.points > 0 ? row.points : 1,
    payload,
    explanation: row.explanation ?? null,
    sectionId: row.sectionId ?? null,
    hasImage: !!row.imagePath,
  };
}

// ---------------------------------------------------------------------------
// Javoblarni tozalash (faqat ma'lum savollar va to'g'ri shakldagi qiymatlar)
// ---------------------------------------------------------------------------

function cleanStr(v: unknown): string {
  return String(v ?? '').slice(0, LIMITS.answerTextMax);
}

export function sanitizeAnswers(questions: ExamQuestion[], raw: unknown): Answers {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: Answers = {};
  for (const q of questions) {
    if (!Object.prototype.hasOwnProperty.call(src, q.id)) continue;
    const v = src[q.id];
    if (v === null || v === undefined) continue;
    switch (q.kind) {
      case 'SINGLE': {
        const ids = new Set((q.payload.options ?? []).map((o) => o.id));
        const s = String(v);
        if (ids.has(s)) out[q.id] = s;
        break;
      }
      case 'MULTIPLE': {
        if (!Array.isArray(v)) break;
        const ids = new Set((q.payload.options ?? []).map((o) => o.id));
        const picked = Array.from(new Set(v.map(String))).filter((x) => ids.has(x));
        if (picked.length) out[q.id] = picked;
        break;
      }
      case 'TRUE_FALSE':
        if (typeof v === 'boolean') out[q.id] = v;
        break;
      case 'SHORT': {
        const s = cleanStr(v);
        if (s.trim()) out[q.id] = s;
        break;
      }
      case 'FILL_BLANK': {
        if (!Array.isArray(v)) break;
        const count = q.payload.blanks?.length ?? 0;
        const arr = Array.from({ length: count }, (_, i) => cleanStr(v[i]));
        if (arr.some((x) => x.trim())) out[q.id] = arr;
        break;
      }
      case 'MATCHING': {
        if (typeof v !== 'object' || Array.isArray(v)) break;
        const ids = new Set((q.payload.pairs ?? []).map((p) => p.id));
        const map: Record<string, string> = {};
        for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
          const r = String(val ?? '');
          if (ids.has(k) && ids.has(r)) map[k] = r;
        }
        if (Object.keys(map).length) out[q.id] = map;
        break;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Baholash
// ---------------------------------------------------------------------------

export type QuestionStatus = 'CORRECT' | 'PARTIAL' | 'WRONG' | 'UNANSWERED';

export interface QuestionResult {
  questionId: string;
  earned: number;
  max: number;
  status: QuestionStatus;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

function hasAnswer(q: ExamQuestion, a: AnswerValue | undefined): boolean {
  if (a === null || a === undefined) return false;
  if (q.kind === 'TRUE_FALSE') return typeof a === 'boolean';
  if (Array.isArray(a)) return a.some((x) => String(x).trim() !== '');
  if (typeof a === 'object') return Object.keys(a).length > 0;
  return String(a).trim() !== '';
}

export function gradeQuestion(q: ExamQuestion, answer: AnswerValue | undefined): QuestionResult {
  const max = q.points;
  const res = (fraction: number): QuestionResult => {
    const f = Math.max(0, Math.min(1, fraction));
    return {
      questionId: q.id,
      earned: round2(max * f),
      max,
      status: !hasAnswer(q, answer) ? 'UNANSWERED' : f >= 1 ? 'CORRECT' : f > 0 ? 'PARTIAL' : 'WRONG',
    };
  };
  if (!hasAnswer(q, answer)) return res(0);

  switch (q.kind) {
    case 'SINGLE': {
      const correct = q.payload.correct ?? [];
      return res(typeof answer === 'string' && correct.includes(answer) ? 1 : 0);
    }
    case 'MULTIPLE': {
      const correct = new Set(q.payload.correct ?? []);
      const picked = new Set(Array.isArray(answer) ? answer.map(String) : []);
      if (correct.size === 0) return res(0);
      let right = 0;
      let wrong = 0;
      for (const p of picked) {
        if (correct.has(p)) right++;
        else wrong++;
      }
      if (right === correct.size && wrong === 0) return res(1);
      return res((right - wrong) / correct.size);
    }
    case 'TRUE_FALSE':
      return res(answer === q.payload.answer ? 1 : 0);
    case 'SHORT':
      return res(matchesAccepted(answer, q.payload.accepted ?? []) ? 1 : 0);
    case 'FILL_BLANK': {
      const blanks = q.payload.blanks ?? [];
      if (blanks.length === 0) return res(0);
      const arr = Array.isArray(answer) ? answer : [];
      const ok = blanks.filter((acc, i) => matchesAccepted(arr[i], acc)).length;
      return res(ok / blanks.length);
    }
    case 'MATCHING': {
      const pairs = q.payload.pairs ?? [];
      if (pairs.length === 0) return res(0);
      const map = answer && typeof answer === 'object' && !Array.isArray(answer) ? (answer as Record<string, string>) : {};
      const rightText = new Map(pairs.map((p) => [p.id, normalizeAnswerText(p.right)]));
      const ok = pairs.filter((p) => {
        const chosen = map[p.id];
        return chosen !== undefined && rightText.get(chosen) === normalizeAnswerText(p.right);
      }).length;
      return res(ok / pairs.length);
    }
  }
}

export interface ExamResult {
  score: number;
  maxScore: number;
  percent: number;
  passed: boolean | null;
  correctCount: number;
  totalCount: number;
  questions: QuestionResult[];
}

export function gradeExam(questions: ExamQuestion[], answers: Answers, passPercent: number | null): ExamResult {
  const results = questions.map((q) => gradeQuestion(q, answers[q.id]));
  const score = round2(results.reduce((s, r) => s + r.earned, 0));
  const maxScore = results.reduce((s, r) => s + r.max, 0);
  const percent = maxScore > 0 ? Math.round((score / maxScore) * 1000) / 10 : 0;
  return {
    score,
    maxScore,
    percent,
    passed: passPercent === null ? null : percent >= passPercent,
    correctCount: results.filter((r) => r.status === 'CORRECT').length,
    totalCount: results.length,
    questions: results,
  };
}

/** Eski 1-10 ballik baho va A'lo/Yaxshi/Qoniqarsiz (eski testlar bilan bir xil qoida) */
export function scoreTo10(percent: number): number {
  return Math.max(1, Math.min(10, Math.round(percent / 10)));
}

export function gradeLabelFromPercent(percent: number): 'EXCELLENT' | 'GOOD' | 'UNSATISFACTORY' {
  return percent >= 80 ? 'EXCELLENT' : percent >= 55 ? 'GOOD' : 'UNSATISFACTORY';
}

// ---------------------------------------------------------------------------
// Urug'li (seeded) aralashtirish
// ---------------------------------------------------------------------------

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const arr = items.slice();
  const rnd = mulberry32(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

// ---------------------------------------------------------------------------
// O'quvchiga beriladigan "varaq" (to'g'ri javoblarsiz)
// ---------------------------------------------------------------------------

export interface PaperQuestion {
  id: string;
  kind: QuestionKind;
  text: string;
  points: number;
  hasImage: boolean;
  options?: ChoiceOption[];
  segments?: BlankSegment[];
  blankCount?: number;
  lefts?: { id: string; text: string }[];
  rights?: { id: string; text: string }[];
}

export interface PaperSection {
  id: string | null;
  kind: SectionKind;
  title: string | null;
  passage: string | null;
  audioUrl: string | null;
  hasAudio: boolean;
  questions: PaperQuestion[];
}

export function toPaperQuestion(q: ExamQuestion, seed: number, shuffleOptions: boolean): PaperQuestion {
  const base: PaperQuestion = {
    id: q.id,
    kind: q.kind,
    text: q.kind === 'FILL_BLANK' ? '' : q.text,
    points: q.points,
    hasImage: !!q.hasImage,
  };
  const qSeed = (seed ^ hashString(q.id)) >>> 0;
  switch (q.kind) {
    case 'SINGLE':
    case 'MULTIPLE': {
      const opts = (q.payload.options ?? []).map((o) => ({ id: o.id, text: o.text }));
      return { ...base, options: shuffleOptions ? seededShuffle(opts, qSeed) : opts };
    }
    case 'FILL_BLANK': {
      const { segments, blanks } = parseBlanks(q.text);
      return { ...base, segments, blankCount: blanks.length };
    }
    case 'MATCHING': {
      const pairs = q.payload.pairs ?? [];
      const lefts = pairs.map((p) => ({ id: p.id, text: p.left }));
      const rights = pairs.map((p) => ({ id: p.id, text: p.right }));
      // O'ng tomon har doim aralashtiriladi; chap tomon faqat sozlama yoqilganda
      let shuffledRights = seededShuffle(rights, qSeed ^ 0x9e3779b9);
      if (rights.length > 1 && shuffledRights.every((r, i) => r.id === rights[i].id)) {
        shuffledRights = [...rights.slice(1), rights[0]];
      }
      return {
        ...base,
        lefts: shuffleOptions ? seededShuffle(lefts, qSeed) : lefts,
        rights: shuffledRights,
      };
    }
    default:
      return base;
  }
}

/** Bo'limlar tartibi saqlanadi; savollar bo'lim ichida aralashtiriladi (sozlama yoqilsa). */
export function buildPaper(
  sections: ExamSection[],
  questions: ExamQuestion[],
  opts: { seed: number; shuffleQuestions: boolean; shuffleOptions: boolean },
): PaperSection[] {
  const known = new Set(sections.map((s) => s.id));
  const groups: { section: ExamSection | null; qs: ExamQuestion[] }[] = [];
  const loose = questions.filter((q) => !q.sectionId || !known.has(q.sectionId));
  if (loose.length) groups.push({ section: null, qs: loose });
  for (const s of sections) {
    const qs = questions.filter((q) => q.sectionId === s.id);
    if (qs.length) groups.push({ section: s, qs });
  }
  return groups.map((g, gi) => {
    const order = opts.shuffleQuestions ? seededShuffle(g.qs, (opts.seed + gi * 7919) >>> 0) : g.qs;
    return {
      id: g.section?.id ?? null,
      kind: g.section?.kind ?? 'PLAIN',
      title: g.section?.title ?? null,
      passage: g.section?.passage ?? null,
      audioUrl: g.section?.audioUrl ?? null,
      hasAudio: g.section?.hasAudio ?? false,
      questions: order.map((q) => toPaperQuestion(q, opts.seed, opts.shuffleOptions)),
    };
  });
}

// ---------------------------------------------------------------------------
// Natijani ko'rib chiqish (to'g'ri javoblar faqat ruxsat bo'lsa)
// ---------------------------------------------------------------------------

export interface ReviewQuestion extends PaperQuestion {
  answer: AnswerValue;
  earned?: number;
  status?: QuestionStatus;
  correct?: {
    options?: string[];
    answer?: boolean;
    accepted?: string[];
    blanks?: string[][];
    pairs?: { left: string; right: string }[];
  };
  explanation?: string | null;
}

export function buildReview(
  questions: ExamQuestion[],
  answers: Answers,
  result: ExamResult | null,
  opts: { showAnswers: boolean },
): ReviewQuestion[] {
  const byId = new Map((result?.questions ?? []).map((r) => [r.questionId, r]));
  return questions.map((q) => {
    const paper = toPaperQuestion(q, 0, false);
    if (q.kind === 'MATCHING') paper.rights = (q.payload.pairs ?? []).map((p) => ({ id: p.id, text: p.right }));
    const r = byId.get(q.id);
    const item: ReviewQuestion = { ...paper, answer: answers[q.id] ?? null };
    if (opts.showAnswers) {
      item.earned = r?.earned ?? 0;
      item.status = r?.status ?? 'UNANSWERED';
      item.explanation = q.explanation ?? null;
      item.correct =
        q.kind === 'SINGLE' || q.kind === 'MULTIPLE'
          ? { options: q.payload.correct ?? [] }
          : q.kind === 'TRUE_FALSE'
            ? { answer: q.payload.answer }
            : q.kind === 'SHORT'
              ? { accepted: q.payload.accepted ?? [] }
              : q.kind === 'FILL_BLANK'
                ? { blanks: q.payload.blanks ?? [] }
                : { pairs: (q.payload.pairs ?? []).map((p) => ({ left: p.left, right: p.right })) };
    }
    return item;
  });
}

// ---------------------------------------------------------------------------
// Vaqt va urinishlar
// ---------------------------------------------------------------------------

export type Availability = 'NOT_YET' | 'OPEN' | 'CLOSED';

export function availability(now: Date, from: Date | null, to: Date | null): Availability {
  if (from && now.getTime() < from.getTime()) return 'NOT_YET';
  if (to && now.getTime() >= to.getTime()) return 'CLOSED';
  return 'OPEN';
}

/** Urinish tugash vaqti: boshlanish + vaqt chegarasi, lekin test yopilish vaqtidan kech emas */
export function computeDeadline(startedAt: Date, timeLimitMin: number | null, availableTo: Date | null): Date | null {
  const candidates: number[] = [];
  if (timeLimitMin && timeLimitMin > 0) candidates.push(startedAt.getTime() + timeLimitMin * 60_000);
  if (availableTo) candidates.push(availableTo.getTime());
  return candidates.length ? new Date(Math.min(...candidates)) : null;
}

/** Muddat + qo'shimcha muhlat o'tib ketganmi */
export function isPastDeadline(now: Date, deadline: Date | null, graceMs = SUBMIT_GRACE_MS): boolean {
  return !!deadline && now.getTime() > deadline.getTime() + graceMs;
}

export function remainingSeconds(now: Date, deadline: Date | null): number | null {
  if (!deadline) return null;
  return Math.max(0, Math.ceil((deadline.getTime() - now.getTime()) / 1000));
}

/**
 * Topshirishda qaysi javoblar baholanadi:
 * - muddat ichida (muhlat bilan) kelgan bo'lsa, yuborilgan javoblar;
 * - kech kelgan bo'lsa, yuborilgan javoblar rad etiladi va muddatgacha avtosaqlangan javoblar
 *   baholanadi (urinish "avtomatik yakunlangan" deb belgilanadi).
 */
export function resolveSubmission(args: {
  now: Date;
  deadline: Date | null;
  submitted: Answers | null;
  saved: Answers;
  graceMs?: number;
}): { answers: Answers; autoFinished: boolean } {
  if (isPastDeadline(args.now, args.deadline, args.graceMs) || !args.submitted) {
    return { answers: args.saved, autoFinished: isPastDeadline(args.now, args.deadline, args.graceMs) };
  }
  return { answers: args.submitted, autoFinished: false };
}

/** 0 = cheksiz urinish */
export function attemptsLeft(used: number, allowed: number): number | null {
  if (allowed <= 0) return null;
  return Math.max(0, allowed - used);
}

export function canStartNewAttempt(used: number, allowed: number): boolean {
  const left = attemptsLeft(used, allowed);
  return left === null || left > 0;
}

export interface AttemptScoreLike {
  id: string;
  percent: number | null;
  score: number | null;
  submittedAt: Date | null;
}

/** Eng yaxshi urinish: eng yuqori foiz, teng bo'lsa avvalgisi */
export function bestAttempt<T extends AttemptScoreLike>(attempts: T[]): T | null {
  let best: T | null = null;
  for (const a of attempts) {
    if (a.percent === null || a.submittedAt === null) continue;
    if (
      !best ||
      a.percent > (best.percent ?? -1) ||
      (a.percent === best.percent && a.submittedAt.getTime() < (best.submittedAt?.getTime() ?? Infinity))
    ) {
      best = a;
    }
  }
  return best;
}
