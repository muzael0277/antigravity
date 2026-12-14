import { prisma } from '@/lib/prisma';
import { openSecret, sealSecret } from '@/lib/secret-box';

/**
 * SMS provayder qatlami. Hozircha Eskiz.uz (https://notify.eskiz.uz).
 *
 * Kalitlar har bir markaz uchun Sozlamalar sahifasida kiritiladi (`MessageSettings`, parol va token
 * `sealSecret` bilan shifrlangan). Markaz kalit kiritmagan bo'lsa, ixtiyoriy ravishda
 * ESKIZ_EMAIL / ESKIZ_PASSWORD / ESKIZ_FROM env qiymatlari ishlatiladi.
 *
 * Sinov rejimi: SMS_DRY_RUN=1 bo'lsa yoki hech qanday kalit bo'lmasa, provayderga so'rov
 * yuborilmaydi — xabar tarixga "DRY_RUN" holatida yoziladi (pul sarflanmaydi).
 */

export const DEFAULT_ESKIZ_FROM = '4546';
/** Eskiz tokeni 30 kun amal qiladi; xavfsizlik uchun 25 kundan keyin yangilanadi */
const TOKEN_TTL_MS = 25 * 24 * 60 * 60 * 1000;

export function eskizBase(): string {
  // ESKIZ_API_BASE — faqat test uchun (mahalliy soxta server); odatda kerak emas
  return (process.env.ESKIZ_API_BASE?.trim() || 'https://notify.eskiz.uz/api').replace(/\/+$/, '');
}

export function isSmsDryRun(): boolean {
  const v = (process.env.SMS_DRY_RUN || '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

export interface SmsConfig {
  source: 'CENTER' | 'ENV';
  email: string;
  password: string;
  from: string;
}

function envConfig(): SmsConfig | null {
  const email = process.env.ESKIZ_EMAIL?.trim();
  const password = process.env.ESKIZ_PASSWORD?.trim();
  if (!email || !password) return null;
  return { source: 'ENV', email, password, from: process.env.ESKIZ_FROM?.trim() || DEFAULT_ESKIZ_FROM };
}

/** Markaz kalitlari, bo'lmasa env kalitlari, bo'lmasa null (sinov rejimi) */
export async function smsConfig(centerId: string): Promise<SmsConfig | null> {
  const s = await prisma.messageSettings.findUnique({
    where: { centerId },
    select: { eskizEmail: true, eskizPasswordSealed: true, eskizFrom: true },
  });
  const password = openSecret(s?.eskizPasswordSealed);
  if (s?.eskizEmail && password) {
    return { source: 'CENTER', email: s.eskizEmail, password, from: s.eskizFrom || DEFAULT_ESKIZ_FROM };
  }
  return envConfig();
}

/** Bazaga yozilmaydigan holat (UI uchun) */
export async function smsMode(centerId: string): Promise<'DRY_RUN' | 'LIVE'> {
  if (isSmsDryRun()) return 'DRY_RUN';
  return (await smsConfig(centerId)) ? 'LIVE' : 'DRY_RUN';
}

// ---------------------------------------------------------------------------
// Eskiz API
// ---------------------------------------------------------------------------

type EskizResult<T> = { ok: true; status: number; data: T } | { ok: false; status: number; error: string };

async function eskizFetch<T>(
  path: string,
  init: { method: string; form?: Record<string, string>; token?: string }
): Promise<EskizResult<T>> {
  try {
    let body: FormData | undefined;
    if (init.form) {
      body = new FormData();
      for (const [k, v] of Object.entries(init.form)) body.append(k, v);
    }
    const res = await fetch(`${eskizBase()}${path}`, {
      method: init.method,
      headers: init.token ? { Authorization: `Bearer ${init.token}` } : undefined,
      body,
      signal: AbortSignal.timeout(15_000),
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => ({}))) as T & { message?: unknown };
    if (!res.ok) {
      const msg = typeof data?.message === 'string' ? data.message : JSON.stringify(data?.message ?? '');
      return { ok: false, status: res.status, error: (msg || `HTTP ${res.status}`).slice(0, 300) };
    }
    return { ok: true, status: res.status, data };
  } catch (error) {
    console.error('Eskiz request error:', error);
    return { ok: false, status: 0, error: "Eskiz serveriga ulanib bo'lmadi" };
  }
}

/** Email va parol bilan token olish */
export async function eskizLogin(
  email: string,
  password: string
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const r = await eskizFetch<{ data?: { token?: string } }>('/auth/login', {
    method: 'POST',
    form: { email, password },
  });
  if (!r.ok) {
    return { ok: false, error: r.status === 401 ? "Email yoki parol noto'g'ri" : r.error };
  }
  const token = r.data?.data?.token;
  return token ? { ok: true, token } : { ok: false, error: 'Eskiz token qaytarmadi' };
}

// ENV kalitlari uchun token xotirada saqlanadi (har bir server jarayonida)
let envToken: { token: string; at: number; email: string } | null = null;

async function getToken(centerId: string, cfg: SmsConfig, force = false): Promise<string | { error: string }> {
  if (cfg.source === 'ENV') {
    if (!force && envToken && envToken.email === cfg.email && Date.now() - envToken.at < TOKEN_TTL_MS) {
      return envToken.token;
    }
    const r = await eskizLogin(cfg.email, cfg.password);
    if (!r.ok) return { error: r.error };
    envToken = { token: r.token, at: Date.now(), email: cfg.email };
    return r.token;
  }
  if (!force) {
    const s = await prisma.messageSettings.findUnique({
      where: { centerId },
      select: { eskizTokenSealed: true, eskizTokenAt: true },
    });
    const cached = openSecret(s?.eskizTokenSealed);
    if (cached && s?.eskizTokenAt && Date.now() - s.eskizTokenAt.getTime() < TOKEN_TTL_MS) return cached;
  }
  const r = await eskizLogin(cfg.email, cfg.password);
  if (!r.ok) return { error: r.error };
  await prisma.messageSettings.update({
    where: { centerId },
    data: { eskizTokenSealed: sealSecret(r.token), eskizTokenAt: new Date() },
  });
  return r.token;
}

export interface SmsSendResult {
  status: 'SENT' | 'DRY_RUN' | 'FAILED';
  providerId?: string;
  error?: string;
}

/**
 * Bitta SMS yuborish. `phone` — 998XXXXXXXXX formatida (sms-core `smsPhone`).
 * Hech qachon xato tashlamaydi: natija holat bilan qaytadi.
 */
export async function sendSms(centerId: string, phone: string, text: string): Promise<SmsSendResult> {
  if (isSmsDryRun()) return { status: 'DRY_RUN' };
  const cfg = await smsConfig(centerId);
  if (!cfg) return { status: 'DRY_RUN', error: 'SMS provayder ulanmagan' };

  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getToken(centerId, cfg, attempt > 0);
    if (typeof token !== 'string') return { status: 'FAILED', error: `Eskiz: ${token.error}` };
    const r = await eskizFetch<{ id?: string | number; status?: string }>('/message/sms/send', {
      method: 'POST',
      token,
      form: { mobile_phone: phone, message: text, from: cfg.from },
    });
    if (r.ok) {
      return { status: 'SENT', providerId: r.data?.id !== undefined ? String(r.data.id) : undefined };
    }
    // Token eskirgan: bir marta qayta kirib ko'ramiz
    if (r.status === 401 && attempt === 0) continue;
    return { status: 'FAILED', error: `Eskiz: ${r.error}` };
  }
  return { status: 'FAILED', error: 'Eskiz: avtorizatsiya xatosi' };
}
