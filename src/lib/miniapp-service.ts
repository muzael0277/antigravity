import { prisma } from './prisma';
import { centerBot, platformBot } from './telegram';
import { verifyInitData, normalizeConfig, type InitDataResult, type MiniAppConfig } from './miniapp-core';

/** Markaz slug'i bo'yicha markaz va uning Mini App brendingi (ochiq ma'lumot: nom/rang/logo/salomlashuv/aloqa) */
export async function centerBySlug(slug: unknown) {
  const s = typeof slug === 'string' ? slug.trim().toLowerCase() : '';
  if (!/^[a-z0-9-]{1,80}$/.test(s)) return null;
  const c = await prisma.center.findUnique({
    where: { slug: s },
    select: { id: true, name: true, slug: true, phone: true, address: true, miniAppConfig: true, blockedAt: true },
  });
  return c;
}

export function brandingOf(c: { name: string; phone: string | null; address: string | null; miniAppConfig: unknown }): MiniAppConfig & { centerName: string } {
  const cfg = normalizeConfig(c.miniAppConfig);
  return {
    ...cfg,
    appName: cfg.appName ?? c.name,
    contact: { ...cfg.contact, phone: cfg.contact.phone ?? c.phone, address: cfg.contact.address ?? c.address },
    centerName: c.name,
  };
}

/**
 * initData ni markazning o'z boti tokeni bilan, bo'lmasa (yoki mos kelmasa) platforma boti tokeni bilan tekshiradi.
 * Mini App qaysi bot orqali ochilgan bo'lsa, shu botning tokeni imzoni tasdiqlaydi.
 */
export async function verifyForCenter(centerId: string, initData: unknown, nowSec = Math.floor(Date.now() / 1000)): Promise<InitDataResult> {
  const tokens: string[] = [];
  const own = await centerBot(centerId);
  if (own) tokens.push(own.token);
  const plat = platformBot();
  if (plat && !tokens.includes(plat.token)) tokens.push(plat.token);
  if (tokens.length === 0) return { ok: false, reason: 'NO_TOKEN' };
  let last: InitDataResult = { ok: false, reason: 'BAD_HASH' };
  for (const t of tokens) {
    last = verifyInitData(initData, t, nowSec);
    if (last.ok) return last;
  }
  return last;
}
