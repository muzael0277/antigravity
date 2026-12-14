import * as S from '@/lib/sms-core';

/** Xabar matni chegarasi (6 qismli lotin SMS ~918 belgi) */
export const MAX_TEXT = 1000;

export function parseMessageText(raw: unknown): { ok: true; text: string } | { ok: false; error: string } {
  const text = String(raw ?? '').replace(/\r\n/g, '\n').trim();
  if (!text) return { ok: false, error: 'Xabar matnini kiriting' };
  if (text.length > MAX_TEXT) return { ok: false, error: `Matn ${MAX_TEXT} belgidan oshmasin` };
  const unknown = S.unknownVars(text);
  if (unknown.length) {
    return {
      ok: false,
      error: `Noma'lum o'zgaruvchi: ${unknown.map((u) => `{${u}}`).join(', ')}. Mavjudlari: ${S.TEMPLATE_VARS.map((v) => `{${v}}`).join(' ')}`,
    };
  }
  return { ok: true, text };
}

export function parseTemplateInput(
  body: Record<string, unknown>
): { ok: true; name: string; text: string } | { ok: false; error: string } {
  const name = String(body.name ?? '').trim();
  if (name.length < 2 || name.length > 80) {
    return { ok: false, error: 'Shablon nomi 2–80 belgi bo\'lsin' };
  }
  const t = parseMessageText(body.text);
  if (!t.ok) return t;
  return { ok: true, name, text: t.text };
}
