import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireCenterAdmin } from '@/lib/ai-agent-auth';
import { isChatMode } from '@/lib/agent-gate';

/**
 * Bitta chat uchun: mode (DEFAULT | ON | OFF) yoki pauza (pauseMinutes; 0 = pauzani olib tashlash).
 */
export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireCenterAdmin();
  if (error) return error;
  const { id } = await context.params;
  const body = await req.json().catch(() => ({}));
  const data: { mode?: string; pausedUntil?: Date | null } = {};
  if (body.mode !== undefined) {
    if (!isChatMode(body.mode)) return NextResponse.json({ error: "Rejim noto'g'ri" }, { status: 400 });
    data.mode = body.mode;
  }
  if (body.pauseMinutes !== undefined) {
    const m = Number(body.pauseMinutes);
    if (!Number.isInteger(m) || m < 0 || m > 7 * 24 * 60) {
      return NextResponse.json({ error: "Pauza noto'g'ri" }, { status: 400 });
    }
    data.pausedUntil = m === 0 ? null : new Date(Date.now() + m * 60_000);
  }
  if (Object.keys(data).length === 0) return NextResponse.json({ error: "O'zgarish yo'q" }, { status: 400 });
  const { count } = await prisma.agentChat.updateMany({ where: { id, centerId: user.centerId }, data });
  if (count === 0) return NextResponse.json({ error: 'Chat topilmadi' }, { status: 404 });
  return NextResponse.json({ ok: true, ...data });
}
