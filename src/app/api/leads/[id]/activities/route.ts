import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { logActivity } from '@/lib/lead-service';

const TYPES = ['NOTE', 'CALL'] as const;

/** Qo'lda yozuv qo'shish: izoh yoki qo'ng'iroq. Qo'ng'iroq "oxirgi aloqa" vaqtini yangilaydi. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  if (!(await can(user, 'leads', 'edit'))) return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const type = String(body.type || 'NOTE');
  if (!(TYPES as readonly string[]).includes(type)) return NextResponse.json({ error: "Yozuv turi noto'g'ri" }, { status: 400 });
  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 1000) : '';
  if (!text) return NextResponse.json({ error: 'Matnni kiriting' }, { status: 400 });
  const lead = await prisma.lead.findFirst({ where: { id, centerId: user.centerId }, select: { id: true } });
  if (!lead) return NextResponse.json({ error: 'Lid topilmadi' }, { status: 404 });
  await logActivity(user.centerId, id, type, text, user.id);
  if (type === 'CALL') await prisma.lead.update({ where: { id }, data: { lastContactAt: new Date() } });
  return NextResponse.json({ ok: true }, { status: 201 });
}
