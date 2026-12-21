import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { centerBot, tgApi } from '@/lib/telegram';
import { appOrigin } from '@/lib/social-auth';
import { normalizeConfig } from '@/lib/miniapp-core';

/** Markaz botining menyu tugmasini Mini App'ga o'rnatadi (faqat markazning o'z boti; platforma botiga tegilmaydi). */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId || !(await can(user, 'settings', 'edit'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  const bot = await centerBot(user.centerId);
  if (!bot) return NextResponse.json({ error: "Avval Sozlamalarda markaz Telegram botini qo'shing" }, { status: 400 });
  const c = await prisma.center.findUnique({ where: { id: user.centerId }, select: { slug: true, name: true, miniAppConfig: true } });
  if (!c) return NextResponse.json({ error: 'Markaz topilmadi' }, { status: 404 });
  const origin = appOrigin(req);
  if (!origin.startsWith('https://')) return NextResponse.json({ error: "Mini App faqat https:// manzilda ishlaydi (APP_URL ni tekshiring)" }, { status: 400 });
  const text = (normalizeConfig(c.miniAppConfig).appName ?? c.name).slice(0, 16);
  const r = await tgApi(bot.token, 'setChatMenuButton', { menu_button: { type: 'web_app', text, web_app: { url: `${origin}/miniapp?markaz=${c.slug}` } } });
  if (!r.ok) return NextResponse.json({ error: `Telegram: ${r.description ?? 'xato'}` }, { status: 502 });
  audit(user, { section: 'settings', action: 'UPDATE', entityType: 'Center', entityId: user.centerId, summary: "Bot menyu tugmasi Mini App'ga o'rnatildi" });
  return NextResponse.json({ ok: true });
}
