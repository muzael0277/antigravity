import { NextRequest, NextResponse } from 'next/server';
import { fail, guarded, requireArchive } from '@/lib/archive-http';
import { updateReason } from '@/lib/archive-service';
import { audit } from '@/lib/audit';

/** Sababni qayta nomlash yoki o'chirib qo'yish (isActive=false). Eski yozuvlardagi matn o'zgarmaydi */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const a = await requireArchive();
  if ('res' in a) return a.res;
  if (!a.admin) return fail("Huquq yo'q", 403);
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { name?: unknown; isActive?: unknown } | null;
  if (!body) return fail("Noto'g'ri so'rov", 400);
  return guarded(async () => {
    const reason = await updateReason(a.centerId, id, body);
    audit(a.user, { section: 'settings', action: 'UPDATE', entityType: 'ReasonDef', entityId: id, summary: `Sabab o'zgartirildi: ${reason.name}${reason.isActive ? '' : ' (o\'chirildi)'}` });
    return NextResponse.json({ reason });
  });
}
