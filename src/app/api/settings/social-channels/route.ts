import { NextRequest, NextResponse } from 'next/server';
import { featureBlock } from '@/lib/plan-service';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { appOrigin } from '@/lib/social-auth';
import {
  CHANNEL_LABELS,
  SOCIAL_CHANNELS,
  isSocialChannel,
  maskSecret,
  newVerifyToken,
  type SocialChannelKey,
} from '@/lib/social-core';
import {
  openChannelSecrets,
  sealChannelSecrets,
} from '@/lib/social-agent';

const GRAPH_BASE = () => (process.env.GRAPH_API_BASE || 'https://graph.facebook.com/v21.0').replace(/\/+$/, '');

/** Markaz sozlamalari huquqi (standart: faqat ADMIN) */
async function requireAdmin() {
  const user = await getCurrentUser();
  return user && user.centerId && (await can(user, 'settings', 'edit')) ? user : null;
}

/** Kalit to'g'riligini Meta'dan so'rab tekshirish */
async function verifyWithGraph(
  channel: SocialChannelKey,
  externalId: string,
  accessToken: string
): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  const fields = channel === 'INSTAGRAM' ? 'id,username' : 'id,name';
  try {
    const res = await fetch(`${GRAPH_BASE()}/${externalId}?fields=${fields}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
      name?: string;
      username?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error?.message || 'Token yoki ID noto\'g\'ri' };
    }
    return { ok: true, name: data.name || data.username || externalId };
  } catch {
    return { ok: false, error: 'Meta serveriga ulanib bo\'lmadi' };
  }
}

/** Facebook/Instagram xabarlarini shu sahifaga yo'naltirish (best-effort) */
async function subscribeMessages(externalId: string, accessToken: string): Promise<boolean> {
  try {
    const res = await fetch(`${GRAPH_BASE()}/${externalId}/subscribed_apps`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscribed_fields: ['messages'] }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Markazning barcha kanallari holati. Maxfiy qiymatlar faqat niqoblangan holda. */
export async function GET(req: NextRequest) {
  const user = await requireAdmin();
  if (!user) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

  const rows = await prisma.socialChannel.findMany({ where: { centerId: user.centerId! } });
  const origin = appOrigin(req);
  const channels = SOCIAL_CHANNELS.map((channel) => {
    const row = rows.find((r) => r.channel === channel);
    const secrets = row ? openChannelSecrets(row.secretsSealed) : null;
    return {
      channel,
      label: CHANNEL_LABELS[channel],
      connected: !!row,
      needsReconnect: !!row && !secrets,
      externalId: row?.externalId ?? null,
      enabled: row?.enabled ?? false,
      tokenMasked: secrets ? maskSecret(secrets.accessToken) : null,
      verifyToken: row?.verifyToken ?? null,
      webhookUrl: `${origin}/api/social/webhook/${user.centerId}/${channel.toLowerCase()}`,
      updatedAt: row?.updatedAt ?? null,
    };
  });
  const center = await prisma.center.findUnique({
    where: { id: user.centerId! },
    select: { telegramBotToken: true, telegramBotUsername: true, aiReplyTelegram: true },
  });
  return NextResponse.json({
    channels,
    telegram: {
      connected: !!center?.telegramBotToken,
      username: center?.telegramBotUsername ?? null,
      aiEnabled: center?.aiReplyTelegram ?? false,
    },
  });
}

/** Kanalni ulash yoki kalitlarni yangilash */
export async function POST(req: NextRequest) {
  const user = await requireAdmin();
  if (!user) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });

  {
    const blocked = await featureBlock(user.centerId!, 'aiAgent');
    if (blocked) return NextResponse.json({ error: blocked, planLimit: true }, { status: 402 });
  }
  const body = await req.json().catch(() => ({}));
  const channel = String(body.channel || '').toUpperCase();
  if (!isSocialChannel(channel)) {
    return NextResponse.json({ error: "Noto'g'ri kanal" }, { status: 400 });
  }
  const externalId = String(body.externalId || '').trim();
  const accessToken = String(body.accessToken || '').trim();
  const appSecret = String(body.appSecret || '').trim();

  if (!/^\d{5,30}$/.test(externalId)) {
    return NextResponse.json(
      { error: 'ID raqamlardan iborat bo\'lishi kerak' },
      { status: 400 }
    );
  }
  if (accessToken.length < 20) {
    return NextResponse.json({ error: 'Access token kiritilmagan yoki juda qisqa' }, { status: 400 });
  }
  if (appSecret.length < 16) {
    return NextResponse.json({ error: 'App secret kiritilmagan yoki juda qisqa' }, { status: 400 });
  }

  const checked = await verifyWithGraph(channel, externalId, accessToken);
  if (!checked.ok) {
    return NextResponse.json({ error: `Meta tekshiruvi o'tmadi: ${checked.error}` }, { status: 400 });
  }

  const sealed = sealChannelSecrets({ accessToken, appSecret });
  await prisma.socialChannel.upsert({
    where: { centerId_channel: { centerId: user.centerId!, channel } },
    create: {
      centerId: user.centerId!,
      channel,
      externalId,
      secretsSealed: sealed,
      verifyToken: newVerifyToken(),
      enabled: true,
    },
    // verifyToken yangilanmaydi: Meta sozlamasi buzilmasin
    update: { externalId, secretsSealed: sealed, enabled: true },
  });

  const subscribed = await subscribeMessages(externalId, accessToken);
  audit(user, {
    section: 'settings',
    action: 'UPDATE',
    entityType: 'SocialChannel',
    entityId: channel,
    summary: `${CHANNEL_LABELS[channel]} ulandi`,
    after: { channel, externalId, enabled: true, accessToken: 'set', appSecret: 'set' },
  });

  return NextResponse.json({
    ok: true,
    name: checked.name,
    subscribed,
    message: subscribed
      ? `${CHANNEL_LABELS[channel]} ulandi va xabarlar shu serverga yo'naltirildi.`
      : `${CHANNEL_LABELS[channel]} ulandi. Meta'da webhook obunasini qo'lda yoqing (pastdagi yo'riqnoma).`,
  });
}

/** AI javobini yoqish yoki o'chirish */
export async function PATCH(req: NextRequest) {
  const user = await requireAdmin();
  if (!user) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const channel = String(body.channel || '').toUpperCase();
  if (typeof body.enabled !== 'boolean') {
    return NextResponse.json({ error: "Noto'g'ri so'rov" }, { status: 400 });
  }
  if (channel === 'TELEGRAM') {
    const center = await prisma.center.findUnique({
      where: { id: user.centerId! },
      select: { telegramBotToken: true },
    });
    if (body.enabled && !center?.telegramBotToken) {
      return NextResponse.json({ error: 'Avval markaz Telegram botini ulang' }, { status: 400 });
    }
    if (body.enabled) {
      const blocked = await featureBlock(user.centerId!, 'aiAgent');
      if (blocked) return NextResponse.json({ error: blocked, planLimit: true }, { status: 402 });
    }
    await prisma.center.update({ where: { id: user.centerId! }, data: { aiReplyTelegram: body.enabled } });
    audit(user, {
      section: 'settings',
      action: 'UPDATE',
      entityType: 'SocialChannel',
      entityId: 'TELEGRAM',
      summary: `Telegram AI javobi ${body.enabled ? 'yoqildi' : "o'chirildi"}`,
      after: { aiReplyTelegram: body.enabled },
    });
    return NextResponse.json({ ok: true });
  }
  if (!isSocialChannel(channel)) {
    return NextResponse.json({ error: "Noto'g'ri so'rov" }, { status: 400 });
  }
  const res = await prisma.socialChannel.updateMany({
    where: { centerId: user.centerId!, channel },
    data: { enabled: body.enabled },
  });
  if (res.count === 0) return NextResponse.json({ error: 'Kanal ulanmagan' }, { status: 404 });
  audit(user, {
    section: 'settings',
    action: 'UPDATE',
    entityType: 'SocialChannel',
    entityId: channel,
    summary: `${CHANNEL_LABELS[channel]} AI javobi ${body.enabled ? 'yoqildi' : "o'chirildi"}`,
    after: { enabled: body.enabled },
  });
  return NextResponse.json({ ok: true });
}

/** Kanalni uzish: kalitlar o'chiriladi, xabarlar tarixi saqlanadi */
export async function DELETE(req: NextRequest) {
  const user = await requireAdmin();
  if (!user) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  const channel = (req.nextUrl.searchParams.get('channel') || '').toUpperCase();
  if (channel === 'TELEGRAM') {
    await prisma.center.update({ where: { id: user.centerId! }, data: { aiReplyTelegram: false } });
    return NextResponse.json({ ok: true });
  }
  if (!isSocialChannel(channel)) {
    return NextResponse.json({ error: "Noto'g'ri kanal" }, { status: 400 });
  }
  await prisma.socialChannel.deleteMany({ where: { centerId: user.centerId!, channel } });
  audit(user, {
    section: 'settings',
    action: 'DELETE',
    entityType: 'SocialChannel',
    entityId: channel,
    summary: `${CHANNEL_LABELS[channel]} uzildi`,
  });
  return NextResponse.json({ ok: true });
}
