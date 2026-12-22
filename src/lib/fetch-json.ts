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

/** JSON so'rov yuborish (POST / PATCH / DELETE) va { ok, data, error } qaytarish */
export async function sendJson<T = Record<string, unknown>>(
  url: string,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  body?: unknown,
): Promise<{ ok: boolean; data: T; error: string }> {
  try {
    const res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    return {
      ok: res.ok,
      data,
      error: res.ok ? '' : data?.error || 'Xatolik yuz berdi',
    };
  } catch {
    return { ok: false, data: {} as T, error: 'Server bilan aloqa uzildi' };
  }
}
