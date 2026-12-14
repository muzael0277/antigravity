import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  attemptsLeft,
  availability,
  bestAttempt,
  buildPaper,
  buildReview,
  canStartNewAttempt,
  computeDeadline,
  gradeExam,
  gradeLabelFromPercent,
  gradeQuestion,
  isPastDeadline,
  matchesAccepted,
  normalizeAnswerText,
  normalizeQuestionInput,
  normalizeSettings,
  parseBlanks,
  questionFromRow,
  remainingSeconds,
  resolveSubmission,
  sanitizeAnswers,
  scoreTo10,
  seededShuffle,
  splitAccepted,
  type ExamQuestion,
  type ExamSection,
} from './exam.ts';

function q(raw: Record<string, unknown>, id = 'q1'): ExamQuestion {
  const r = normalizeQuestionInput(raw, 1);
  if (!r.ok) throw new Error(r.error);
  return { id, ...r.value };
}

const single = q({ kind: 'SINGLE', text: '2+2?', options: [{ text: '3' }, { text: '4', correct: true }, { text: '5' }] }, 's1');
const multi = q(
  {
    kind: 'MULTIPLE',
    text: 'Tub sonlar?',
    points: 4,
    options: [{ text: '2', correct: true }, { text: '3', correct: true }, { text: '4' }, { text: '5', correct: true }],
  },
  'm1',
);
const tf = q({ kind: 'TRUE_FALSE', text: 'Yer dumaloq', answer: true }, 't1');
const short = q({ kind: 'SHORT', text: 'Poytaxt?', accepted: 'Toshkent\nTashkent' }, 'sh1');
const fill = q({ kind: 'FILL_BLANK', text: 'Paris is the {{capital}} of {{France|Fransiya}}.', points: 2 }, 'f1');
const match = q(
  {
    kind: 'MATCHING',
    text: 'Juftlang',
    points: 3,
    pairs: [
      { left: 'cat', right: 'mushuk' },
      { left: 'dog', right: 'it' },
      { left: 'bird', right: 'qush' },
    ],
  },
  'mt1',
);

// --- normalizatsiya ---

test('normalizeAnswerText: harf, bo\'sh joy va apostrof farqlari e\'tiborsiz', () => {
  assert.equal(normalizeAnswerText('  O‘zbekiston   Respublikasi '), "o'zbekiston respublikasi");
  assert.equal(normalizeAnswerText('Oʻzbek'), normalizeAnswerText("o'zbek"));
  assert.equal(normalizeAnswerText('O`zbek'), "o'zbek");
  assert.equal(normalizeAnswerText(null), '');
});

test('matchesAccepted: bir nechta javobdan biri mos kelsa to\'g\'ri', () => {
  assert.equal(matchesAccepted('  tashkent ', ['Toshkent', 'Tashkent']), true);
  assert.equal(matchesAccepted('Samarqand', ['Toshkent']), false);
  assert.equal(matchesAccepted('   ', ['']), false);
});

test('splitAccepted: satr va | bo\'yicha ajratadi, takror va bo\'shlarni tashlaydi', () => {
  assert.deepEqual(splitAccepted('a|b\nA\n\n c '), ['a', 'b', 'c']);
  assert.deepEqual(splitAccepted(['x', 'X ', '']), ['x']);
});

test('parseBlanks: bo\'sh joylar va qabul qilinadigan javoblar', () => {
  const r = parseBlanks('I {{am|\'m}} a {{student}}.');
  assert.deepEqual(r.blanks, [['am', "'m"], ['student']]);
  assert.deepEqual(r.segments, ['I ', { blank: 0 }, ' a ', { blank: 1 }, '.']);
  assert.deepEqual(parseBlanks('blanksiz').blanks, []);
});

// --- konstruktor tekshiruvi ---

test('SINGLE: aynan bitta to\'g\'ri variant talab qilinadi', () => {
  assert.equal(normalizeQuestionInput({ kind: 'SINGLE', text: 'x', options: [{ text: 'a' }, { text: 'b' }] }, 1).ok, false);
  assert.equal(
    normalizeQuestionInput({ kind: 'SINGLE', text: 'x', options: [{ text: 'a', correct: true }, { text: 'b', correct: true }] }, 1).ok,
    false,
  );
  assert.equal(normalizeQuestionInput({ kind: 'SINGLE', text: 'x', options: [{ text: 'a', correct: true }] }, 1).ok, false);
  assert.deepEqual(single.payload.correct, ['B']);
});

test('variantlar: bo\'sh variantlar tashlanadi, takror variant rad etiladi', () => {
  const r = normalizeQuestionInput(
    { kind: 'MULTIPLE', text: 'x', options: [{ text: 'a', correct: true }, { text: '' }, { text: 'b' }] },
    1,
  );
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.value.payload.options?.map((o) => o.id), ['A', 'B']);
  const dup = normalizeQuestionInput({ kind: 'SINGLE', text: 'x', options: [{ text: 'A', correct: true }, { text: ' a ' }] }, 3);
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.match(dup.error, /^3-savol/);
});

test('boshqa turlar: TRUE_FALSE, SHORT, FILL_BLANK, MATCHING tekshiruvi', () => {
  assert.equal(normalizeQuestionInput({ kind: 'TRUE_FALSE', text: 'x' }, 1).ok, false);
  assert.equal(normalizeQuestionInput({ kind: 'SHORT', text: 'x', accepted: ' \n ' }, 1).ok, false);
  assert.equal(normalizeQuestionInput({ kind: 'FILL_BLANK', text: 'no blanks' }, 1).ok, false);
  assert.equal(normalizeQuestionInput({ kind: 'FILL_BLANK', text: 'a {{ }} b' }, 1).ok, false);
  assert.equal(normalizeQuestionInput({ kind: 'MATCHING', text: 'x', pairs: [{ left: 'a', right: 'b' }] }, 1).ok, false);
  assert.equal(
    normalizeQuestionInput({ kind: 'MATCHING', text: 'x', pairs: [{ left: 'a', right: 'b' }, { left: 'c', right: '' }] }, 1).ok,
    false,
  );
  assert.equal(normalizeQuestionInput({ kind: 'ESSAY', text: 'x' }, 1).ok, false);
  assert.equal(normalizeQuestionInput({ kind: 'SINGLE', text: '  ' }, 1).ok, false);
});

test('ball: 1..100 oralig\'ida, noto\'g\'ri qiymat 1 ga tushadi', () => {
  assert.equal(q({ kind: 'TRUE_FALSE', text: 'x', answer: false, points: 0 }).points, 1);
  assert.equal(q({ kind: 'TRUE_FALSE', text: 'x', answer: false, points: 1000 }).points, 100);
  assert.equal(q({ kind: 'TRUE_FALSE', text: 'x', answer: false, points: 'abc' }).points, 1);
});

test('normalizeSettings: standartlar, chegaralar va sanalar', () => {
  const d = normalizeSettings({});
  assert.equal(d.ok, true);
  if (d.ok) {
    assert.equal(d.value.timeLimitMin, null);
    assert.equal(d.value.attemptsAllowed, 1);
    assert.equal(d.value.showScore, true);
    assert.equal(d.value.showAnswers, true);
    assert.equal(d.value.passPercent, null);
  }
  const s = normalizeSettings({ timeLimitMin: 9999, attemptsAllowed: 0, passPercent: 60, showAnswers: false });
  assert.equal(s.ok, true);
  if (s.ok) {
    assert.equal(s.value.timeLimitMin, 600);
    assert.equal(s.value.attemptsAllowed, 0);
    assert.equal(s.value.passPercent, 60);
    assert.equal(s.value.showAnswers, false);
  }
  assert.equal(normalizeSettings({ passPercent: 120 }).ok, false);
  assert.equal(normalizeSettings({ availableFrom: 'kecha' }).ok, false);
  assert.equal(
    normalizeSettings({ availableFrom: '2026-12-10T10:00:00Z', availableTo: '2026-12-10T09:00:00Z' }).ok,
    false,
  );
});

// --- eski A-D savollar ---

test('questionFromRow: eski A-D savol SINGLE sifatida o\'qiladi, "-" variant tashlanadi', () => {
  const legacy = questionFromRow({
    id: 'old',
    questionText: '1+1?',
    optionA: '1',
    optionB: '2',
    optionC: '-',
    optionD: '-',
    correctOption: 'B',
  });
  assert.equal(legacy.kind, 'SINGLE');
  assert.equal(legacy.points, 1);
  assert.deepEqual(legacy.payload.options?.map((o) => o.id), ['A', 'B']);
  assert.equal(gradeQuestion(legacy, 'B').status, 'CORRECT');
  assert.equal(gradeQuestion(legacy, 'A').status, 'WRONG');
});

test('questionFromRow: yangi savol payloadJson dan o\'qiladi', () => {
  const row = {
    id: 'n1',
    kind: 'MATCHING',
    questionText: match.text,
    optionA: '',
    optionB: '',
    optionC: '',
    optionD: '',
    correctOption: '',
    payloadJson: JSON.stringify(match.payload),
    points: 3,
    imagePath: 'db:x',
  };
  const r = questionFromRow(row);
  assert.equal(r.kind, 'MATCHING');
  assert.equal(r.points, 3);
  assert.equal(r.hasImage, true);
  assert.equal(r.payload.pairs?.length, 3);
});

// --- baholash ---

test('SINGLE / TRUE_FALSE / SHORT: to\'liq yoki nol', () => {
  assert.deepEqual(gradeQuestion(single, 'B'), { questionId: 's1', earned: 1, max: 1, status: 'CORRECT' });
  assert.equal(gradeQuestion(single, 'A').status, 'WRONG');
  assert.equal(gradeQuestion(single, undefined).status, 'UNANSWERED');
  assert.equal(gradeQuestion(tf, true).status, 'CORRECT');
  assert.equal(gradeQuestion(tf, false).earned, 0);
  assert.equal(gradeQuestion(short, ' TASHKENT ').status, 'CORRECT');
  assert.equal(gradeQuestion(short, 'Buxoro').status, 'WRONG');
  assert.equal(gradeQuestion(short, '   ').status, 'UNANSWERED');
});

test('MULTIPLE: qisman ball = (to\'g\'ri − noto\'g\'ri) / to\'g\'ri soni, manfiy emas', () => {
  // to'g'ri: A, B, D (3 ta), 4 ball
  assert.equal(gradeQuestion(multi, ['A', 'B', 'D']).earned, 4);
  assert.equal(gradeQuestion(multi, ['A', 'B', 'D']).status, 'CORRECT');
  assert.equal(gradeQuestion(multi, ['A', 'B']).earned, 2.67);
  assert.equal(gradeQuestion(multi, ['A', 'B']).status, 'PARTIAL');
  assert.equal(gradeQuestion(multi, ['A', 'B', 'C']).earned, 1.33);
  assert.equal(gradeQuestion(multi, ['A', 'B', 'C', 'D']).status, 'PARTIAL');
  assert.equal(gradeQuestion(multi, ['C']).earned, 0);
  assert.equal(gradeQuestion(multi, ['A', 'C']).earned, 0);
  assert.equal(gradeQuestion(multi, ['A', 'C']).status, 'WRONG');
});

test('FILL_BLANK: har bir joy uchun qisman ball', () => {
  assert.equal(gradeQuestion(fill, ['Capital', 'fransiya']).earned, 2);
  assert.equal(gradeQuestion(fill, ['capital', 'Germany']).earned, 1);
  assert.equal(gradeQuestion(fill, ['capital', 'Germany']).status, 'PARTIAL');
  assert.equal(gradeQuestion(fill, ['', '']).status, 'UNANSWERED');
});

test('MATCHING: to\'g\'ri juftlar ulushi', () => {
  assert.equal(gradeQuestion(match, { p1: 'p1', p2: 'p2', p3: 'p3' }).earned, 3);
  assert.equal(gradeQuestion(match, { p1: 'p1', p2: 'p3', p3: 'p2' }).earned, 1);
  assert.equal(gradeQuestion(match, { p1: 'p2' }).status, 'WRONG');
});

test('MATCHING: o\'ng tomoni bir xil juftlar matn bo\'yicha solishtiriladi', () => {
  const same = q({ kind: 'MATCHING', text: 'x', pairs: [{ left: 'a', right: 'unli' }, { left: 'e', right: 'Unli' }] });
  assert.equal(gradeQuestion(same, { p1: 'p2', p2: 'p1' }).status, 'CORRECT');
});

test('gradeExam: jami ball, foiz, o\'tish va to\'liq to\'g\'rilar soni', () => {
  const qs = [single, multi, tf, short, fill, match];
  const all = gradeExam(
    qs,
    { s1: 'B', m1: ['A', 'B', 'D'], t1: true, sh1: 'toshkent', f1: ['capital', 'France'], mt1: { p1: 'p1', p2: 'p2', p3: 'p3' } },
    80,
  );
  assert.equal(all.maxScore, 1 + 4 + 1 + 1 + 2 + 3);
  assert.equal(all.score, 12);
  assert.equal(all.percent, 100);
  assert.equal(all.passed, true);
  assert.equal(all.correctCount, 6);

  const half = gradeExam(qs, { s1: 'B', m1: ['A', 'B'], f1: ['capital', ''] }, 50);
  assert.equal(half.score, 1 + 2.67 + 1);
  assert.equal(half.percent, 38.9);
  assert.equal(half.passed, false);
  assert.equal(half.correctCount, 1);
  assert.equal(gradeExam(qs, {}, null).passed, null);
  assert.equal(gradeExam([], {}, 50).percent, 0);
});

test('sanitizeAnswers: noma\'lum savol va noto\'g\'ri shakldagi javoblar tashlanadi', () => {
  const qs = [single, multi, tf, short, fill, match];
  const clean = sanitizeAnswers(qs, {
    s1: 'Z',
    m1: ['A', 'A', 'Q', 'D'],
    t1: 'true',
    sh1: 'x'.repeat(2000),
    f1: ['a'],
    mt1: { p1: 'p2', zz: 'p1', p2: 'nope' },
    hack: 'B',
    __proto__: { s1: 'B' },
  });
  assert.equal('s1' in clean, false);
  assert.deepEqual(clean.m1, ['A', 'D']);
  assert.equal('t1' in clean, false);
  assert.equal((clean.sh1 as string).length, 500);
  assert.deepEqual(clean.f1, ['a', '']);
  assert.deepEqual(clean.mt1, { p1: 'p2' });
  assert.equal('hack' in clean, false);
  assert.deepEqual(sanitizeAnswers(qs, 'garbage'), {});
  assert.deepEqual(sanitizeAnswers(qs, [1, 2]), {});
});

test('scoreTo10 va gradeLabelFromPercent eski qoidaga mos', () => {
  assert.equal(scoreTo10(0), 1);
  assert.equal(scoreTo10(100), 10);
  assert.equal(scoreTo10(54), 5);
  assert.equal(gradeLabelFromPercent(80), 'EXCELLENT');
  assert.equal(gradeLabelFromPercent(55), 'GOOD');
  assert.equal(gradeLabelFromPercent(54.9), 'UNSATISFACTORY');
});

// --- aralashtirish va varaq ---

test('seededShuffle: bir xil urug\' — bir xil tartib, elementlar yo\'qolmaydi', () => {
  const items = Array.from({ length: 20 }, (_, i) => i);
  const a = seededShuffle(items, 42);
  const b = seededShuffle(items, 42);
  const c = seededShuffle(items, 43);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.deepEqual([...a].sort((x, y) => x - y), items);
  assert.deepEqual(items, Array.from({ length: 20 }, (_, i) => i), 'asl massiv o\'zgarmaydi');
});

const sections: ExamSection[] = [
  { id: 'L', kind: 'LISTENING', title: 'Listening', passage: null, audioUrl: 'https://x/a.mp3', hasAudio: false },
  { id: 'R', kind: 'READING', title: 'Reading', passage: 'Matn', audioUrl: null, hasAudio: false },
];

test('buildPaper: bo\'lim tartibi saqlanadi, to\'g\'ri javoblar chiqmaydi', () => {
  const qs = [
    { ...single, sectionId: 'R' },
    { ...multi, sectionId: 'L' },
    { ...fill, sectionId: 'L' },
    { ...match, sectionId: 'R' },
    { ...tf, sectionId: null },
  ];
  const paper = buildPaper(sections, qs, { seed: 7, shuffleQuestions: false, shuffleOptions: false });
  assert.deepEqual(paper.map((s) => s.id), [null, 'L', 'R']);
  assert.deepEqual(paper[1].questions.map((x) => x.id), ['m1', 'f1']);
  assert.equal(paper[2].passage, 'Matn');
  const json = JSON.stringify(paper);
  assert.equal(json.includes('"correct"'), false);
  assert.equal(json.includes('"accepted"'), false);
  assert.equal(json.includes('Fransiya'), false, "bo'sh joy javobi chiqmasligi kerak");
  const f = paper[1].questions[1];
  assert.equal(f.text, '');
  assert.equal(f.blankCount, 2);
  const m = paper[2].questions.find((x) => x.id === 'mt1')!;
  assert.deepEqual(m.lefts?.map((l) => l.id), ['p1', 'p2', 'p3']);
  assert.notDeepEqual(m.rights?.map((r) => r.id), ['p1', 'p2', 'p3'], "o'ng tomon aralashtiriladi");
});

test('buildPaper: aralashtirish urug\'ga bog\'liq va qayta tiklanadi', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ ...single, id: `x${i}`, sectionId: 'L' }));
  const opts = { seed: 99, shuffleQuestions: true, shuffleOptions: true };
  const p1 = buildPaper(sections, many, opts);
  const p2 = buildPaper(sections, many, opts);
  assert.deepEqual(p1, p2);
  const order = p1[0].questions.map((x) => x.id);
  assert.notDeepEqual(order, many.map((x) => x.id));
  assert.deepEqual([...order].sort(), many.map((x) => x.id).sort());
  const other = buildPaper(sections, many, { ...opts, seed: 100 });
  assert.notDeepEqual(other[0].questions.map((x) => x.id), order);
});

test('buildReview: showAnswers=false bo\'lsa to\'g\'ri javob va izoh berilmaydi', () => {
  const withExpl = { ...tf, explanation: 'Chunki...' };
  const res = gradeExam([withExpl], { t1: false }, null);
  const hidden = buildReview([withExpl], { t1: false }, res, { showAnswers: false });
  assert.equal(hidden[0].answer, false);
  assert.equal(hidden[0].correct, undefined);
  assert.equal(hidden[0].explanation, undefined);
  assert.equal(hidden[0].status, undefined);
  const shown = buildReview([withExpl], { t1: false }, res, { showAnswers: true });
  assert.deepEqual(shown[0].correct, { answer: true });
  assert.equal(shown[0].status, 'WRONG');
  assert.equal(shown[0].explanation, 'Chunki...');
});

// --- vaqt va urinishlar ---

const t0 = new Date('2026-12-14T10:00:00Z');
const plus = (ms: number) => new Date(t0.getTime() + ms);

test('availability: oldin, ochiq, yopiq', () => {
  assert.equal(availability(t0, plus(1000), null), 'NOT_YET');
  assert.equal(availability(t0, null, null), 'OPEN');
  assert.equal(availability(t0, plus(-1000), plus(1000)), 'OPEN');
  assert.equal(availability(t0, null, t0), 'CLOSED');
});

test('computeDeadline: vaqt chegarasi va yopilish vaqtining eng ertasi', () => {
  assert.equal(computeDeadline(t0, null, null), null);
  assert.deepEqual(computeDeadline(t0, 30, null), plus(30 * 60_000));
  assert.deepEqual(computeDeadline(t0, 30, plus(10 * 60_000)), plus(10 * 60_000));
  assert.deepEqual(computeDeadline(t0, null, plus(5000)), plus(5000));
});

test('isPastDeadline va remainingSeconds: muhlat hisobga olinadi', () => {
  const dl = plus(60_000);
  assert.equal(isPastDeadline(plus(60_000 + 29_000), dl), false);
  assert.equal(isPastDeadline(plus(60_000 + 31_000), dl), true);
  assert.equal(isPastDeadline(plus(10 ** 9), null), false);
  assert.equal(remainingSeconds(t0, dl), 60);
  assert.equal(remainingSeconds(plus(120_000), dl), 0);
  assert.equal(remainingSeconds(t0, null), null);
});

test('resolveSubmission: kech yuborilgan javob o\'rniga saqlangan javob baholanadi', () => {
  const dl = plus(60_000);
  const saved = { s1: 'A' };
  const submitted = { s1: 'B' };
  assert.deepEqual(resolveSubmission({ now: plus(30_000), deadline: dl, submitted, saved }), {
    answers: submitted,
    autoFinished: false,
  });
  assert.deepEqual(resolveSubmission({ now: plus(200_000), deadline: dl, submitted, saved }), {
    answers: saved,
    autoFinished: true,
  });
  assert.deepEqual(resolveSubmission({ now: plus(200_000), deadline: null, submitted, saved }), {
    answers: submitted,
    autoFinished: false,
  });
  assert.deepEqual(resolveSubmission({ now: t0, deadline: dl, submitted: null, saved }), {
    answers: saved,
    autoFinished: false,
  });
});

test('urinishlar: 0 = cheksiz', () => {
  assert.equal(attemptsLeft(3, 0), null);
  assert.equal(canStartNewAttempt(50, 0), true);
  assert.equal(attemptsLeft(1, 3), 2);
  assert.equal(canStartNewAttempt(3, 3), false);
  assert.equal(attemptsLeft(5, 3), 0);
});

test('bestAttempt: eng yuqori foiz, teng bo\'lsa birinchisi; topshirilmaganlar e\'tiborsiz', () => {
  const list = [
    { id: 'a', percent: 70, score: 7, submittedAt: plus(1000) },
    { id: 'b', percent: 90, score: 9, submittedAt: plus(3000) },
    { id: 'c', percent: 90, score: 9, submittedAt: plus(2000) },
    { id: 'd', percent: null, score: null, submittedAt: null },
  ];
  assert.equal(bestAttempt(list)?.id, 'c');
  assert.equal(bestAttempt([]), null);
});
