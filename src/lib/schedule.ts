/**
 * Guruh dars jadvali yordamchilari: kunlarni o'qish va vaqt to'qnashuvini aniqlash.
 * Kunlar "Du-Chor-Ju", "Se-Pay-Sha" yoki "Har kuni" ko'rinishida saqlanadi.
 */
const DAY_TOKENS: Record<string, number> = {
  du: 1,
  dushanba: 1,
  se: 2,
  seshanba: 2,
  chor: 3,
  chorshanba: 3,
  pay: 4,
  payshanba: 4,
  ju: 5,
  juma: 5,
  sha: 6,
  shan: 6,
  shanba: 6,
  ya: 7,
  yak: 7,
  yakshanba: 7,
};

export const DAY_OPTIONS = [
  { value: 'Du-Chor-Ju', label: 'Dushanba - Chorshanba - Juma' },
  { value: 'Se-Pay-Sha', label: 'Seshanba - Payshanba - Shanba' },
  { value: 'Har kuni', label: 'Har kuni (Du-Sha)' },
];

export function parseDays(value: string): Set<number> {
  const v = value.trim().toLowerCase();
  if (v.startsWith('har kuni')) return new Set([1, 2, 3, 4, 5, 6]);
  const days = new Set<number>();
  for (const token of v.split(/[\s,;/–-]+/)) {
    const d = DAY_TOKENS[token.replace(/[^a-z']/g, '')];
    if (d) days.add(d);
  }
  return days;
}

/** Ikki guruh bir xil kunda va kesishuvchi vaqtda dars o'tadimi? */
export function schedulesOverlap(
  a: { daysOfWeek: string; startTime: string; endTime: string },
  b: { daysOfWeek: string; startTime: string; endTime: string }
): boolean {
  const da = parseDays(a.daysOfWeek);
  const db = parseDays(b.daysOfWeek);
  const sameDay = [...da].some((d) => db.has(d)) || da.size === 0 || db.size === 0;
  if (!sameDay) return false;
  return a.startTime < b.endTime && b.startTime < a.endTime;
}
