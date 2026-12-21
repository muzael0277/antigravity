import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { MINI_MODULES, normalizeConfig, validateConfigInput } from '@/lib/miniapp-core';
import { appOrigin } from '@/lib/social-auth';

async function requireAdmin() {
  const user = await getCurrentUser();
  return user && user.centerId && (await can(user, 'settings', 'edit')) ? user : null;
}

/** Markaz Mini App sozlamalari (brending, ko'rinadigan modullar, aloqa) va ochish havolasi */
export async function GET(req: NextRequest) {
  const user = await requireAdmin();
  if (!user) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  const c = await prisma.center.findUnique({ where: { id: user.centerId! }, select: { slug: true, name: true, miniAppConfig: true, telegramBotUsername: true } });
  if (!c) return NextResponse.json({ error: 'Markaz topilmadi' }, { status: 404 });
  return NextResponse.json({
    config: normalizeConfig(c.miniAppConfig),
    centerName: c.name,
    url: `${appOrigin(req)}/miniapp?markaz=${c.slug}`,
    hasBot: !!c.telegramBotUsername,
    modules: MINI_MODULES.map((m) => ({ key: m.key, label: m.label, roles: m.roles })),
  });
}

export async function PUT(req: NextRequest) {
  const user = await requireAdmin();
  if (!user) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  const body = await req.json().catch(() => null);
  const v = validateConfigInput(body);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
  await prisma.center.update({ where: { id: user.centerId! }, data: { miniAppConfig: v.value as never } });
  audit(user, { section: 'settings', action: 'UPDATE', entityType: 'Center', entityId: user.centerId!, summary: 'Telegram Mini App sozlamalari yangilandi' });
  return NextResponse.json({ config: v.value });
}
