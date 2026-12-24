/** O'rinbosarlik haqi: SOF hisob (bazasiz). Testlar: substitution.test.ts */

/** O'rinbosar asosiy o'qituvchining bir dars haqidan oladigan ulush */
export const SUBSTITUTE_SHARE = 0.5;

export interface LessonPayInput {
  /** Kelmagan o'qituvchining shu guruh bo'yicha oylik hisobi (stavka turi bo'yicha) */
  rate: { type: string; amount: number } | null;
  groupSum: number;
  /** Shu kuni "Keldi" / "Kechikdi" belgilari */
  marks: number;
  /** Guruhning oydagi darslari */
  groupLessons: number;
  fixedSum: number;
  /** O'qituvchining barcha guruhlaridagi oylik darslari */
  teacherLessons: number;
}

/** Bitta darsning haqi: guruh stavkasi ulushi + qat'iy oylik ulushi */
export function lessonPay(i: LessonPayInput): number {
  let pay = 0;
  if (i.rate?.type === 'PER_ATTENDANCE') pay += i.rate.amount * i.marks;
  else if (i.rate && i.groupLessons > 0) pay += i.groupSum / i.groupLessons;
  if (i.fixedSum > 0 && i.teacherLessons > 0) pay += i.fixedSum / i.teacherLessons;
  return Math.round(pay);
}

export const substitutePay = (pay: number) => Math.round(pay * SUBSTITUTE_SHARE);
