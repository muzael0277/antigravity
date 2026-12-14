import { NextRequest, NextResponse } from 'next/server';
import { requireAiChatUser } from '@/lib/content-access';
import { publishPost } from '@/lib/content-publish';

type Ctx = { params: Promise<{ id: string }> };

/** Odam "Joylash" tugmasini bosdi: darhol nashr. AI bu yo'lni o'zi chaqirmaydi. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const user = await requireAiChatUser('edit');
  if (!user) return NextResponse.json({ error: 'Ruxsat yo\'q' }, { status: 403 });
  const { id } = await params;
  const origin = process.env.APP_URL?.trim() || req.nextUrl.origin;
  const result = await publishPost(user.centerId!, id, origin);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 422 });
  return NextResponse.json({ ok: true });
}
