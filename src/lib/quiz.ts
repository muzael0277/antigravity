/** Testdagi takroriy savolni topish (katta-kichik harf va bo'sh joylar e'tiborsiz) */
export function findDuplicateQuestion(questions: { questionText: string }[]): string | null {
  const seen = new Set<string>();
  for (const q of questions) {
    const key = q.questionText.trim().toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key)) return q.questionText;
    seen.add(key);
  }
  return null;
}

export interface QuizQuestionInput {
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: 'A' | 'B' | 'C' | 'D';
}

export type NormalizeQuizResult =
  | { ok: true; questions: QuizQuestionInput[] }
  | { ok: false; error: string };

/**
 * Yuborilgan savollarni tekshiradi. Bo'sh qatorlar tashlab ketiladi.
 * To'g'ri javob belgilanmagan (yoki bo'sh variant tanlangan) savol xato hisoblanadi,
 * jim ravishda "A" deb olinmaydi.
 */
export function normalizeQuizQuestions(arr: unknown[]): NormalizeQuizResult {
  const questions: QuizQuestionInput[] = [];
  for (const item of arr) {
    const q = (item ?? {}) as Record<string, unknown>;
    const questionText = String(q.questionText ?? '').trim();
    const optionA = String(q.optionA ?? '').trim();
    const optionB = String(q.optionB ?? '').trim();
    // Bo'sh savol qatori (hech narsa yozilmagan) e'tiborga olinmaydi
    if (!questionText && !optionA && !optionB) continue;
    if (!questionText || !optionA || !optionB) {
      return {
        ok: false,
        error: "Har bir savol uchun matn va kamida A, B variantlarini kiriting",
      };
    }
    const optionC = String(q.optionC ?? '').trim() || '-';
    const optionD = String(q.optionD ?? '').trim() || '-';
    const correct = String(q.correctOption ?? '').trim().toUpperCase();
    if (!['A', 'B', 'C', 'D'].includes(correct)) {
      return {
        ok: false,
        error: `"${questionText}" savolida to'g'ri javobni belgilang`,
      };
    }
    const correctText = { A: optionA, B: optionB, C: optionC, D: optionD }[correct as 'A' | 'B' | 'C' | 'D'];
    if (correctText === '-' || !correctText) {
      return {
        ok: false,
        error: `"${questionText}" savolida tanlangan to'g'ri javob bo'sh variant`,
      };
    }
    questions.push({
      questionText,
      optionA,
      optionB,
      optionC,
      optionD,
      correctOption: correct as QuizQuestionInput['correctOption'],
    });
  }
  return { ok: true, questions };
}
