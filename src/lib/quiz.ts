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
