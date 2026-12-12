/**
 * Kichik yordamchi: API'dan JSON olib keladi va { ok, data } qaytaradi.
 * Komponentlarda useEffect ichida xavfsiz ishlatish uchun (setState faqat
 * .then() ichida chaqiriladi — React lint qoidasiga mos).
 */
export async function fetchJson<T = Record<string, unknown>>(
  url: string,
): Promise<{ ok: boolean; data: T }> {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    const data = (await res.json().catch(() => ({}))) as T;
    return { ok: res.ok, data };
  } catch {
    return { ok: false, data: {} as T };
  }
}
