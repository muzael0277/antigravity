import { NextRequest, NextResponse, after } from 'next/server';
import { handleInbound, loadChannel } from '@/lib/social-agent';
import { isSocialChannel, parseInbound, verifyMetaSignature } from '@/lib/social-core';
import { sameSecret } from '@/lib/secret-box';

type Params = { params: Promise<{ centerId: string; channel: string }> };

/** Meta webhook tasdiqlash: hub.verify_token mos kelsa challenge qaytariladi */
export async function GET(req: NextRequest, { params }: Params) {
  const { centerId, channel } = await params;
  if (!isSocialChannel(channel.toUpperCase())) return new NextResponse('Not found', { status: 404 });
  const cfg = await loadChannel(centerId, channel.toUpperCase() as 'INSTAGRAM' | 'FACEBOOK' | 'WHATSAPP');
  const sp = req.nextUrl.searchParams;
  const mode = sp.get('hub.mode') || '';
  const token = sp.get('hub.verify_token') || '';
  const challenge = sp.get('hub.challenge') || '';
  if (cfg && mode === 'subscribe' && sameSecret(token, cfg.verifyToken)) {
    return new NextResponse(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } });
  }
  return new NextResponse('Forbidden', { status: 403 });
}

/**
 * Yangi xabarlar. Imzo (X-Hub-Signature-256) to'g'ri bo'lmasa rad etiladi.
 * Javob darhol qaytariladi, agent javobi after() ichida yuboriladi.
 */
export async function POST(req: NextRequest, { params }: Params) {
  const { centerId, channel } = await params;
  const key = channel.toUpperCase();
  if (!isSocialChannel(key)) return NextResponse.json({ ok: false }, { status: 404 });

  const cfg = await loadChannel(centerId, key);
  if (!cfg) return NextResponse.json({ ok: false }, { status: 404 });

  const raw = await req.text();
  if (!verifyMetaSignature(raw, req.headers.get('x-hub-signature-256'), cfg.appSecret)) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  // Faqat shu kanal va shu sahifa/raqamga tegishli, o'zimiz yubormagan xabarlar
  const messages = parseInbound(payload).filter(
    (m) => m.channel === key && m.externalId === cfg.externalId && !m.isEcho
  );

  if (messages.length > 0) {
    after(async () => {
      for (const msg of messages) {
        try {
          await handleInbound(centerId, cfg, msg);
        } catch (error) {
          console.error(`Social webhook error (${key}):`, error);
        }
      }
    });
  }
  return NextResponse.json({ ok: true });
}
