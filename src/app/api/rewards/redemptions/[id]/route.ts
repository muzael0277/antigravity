import { NextRequest, NextResponse } from 'next/server';
import { audit } from '@/lib/audit';
import { actOnRedemption } from '@/lib/gamify-service';
import { fail, guarded, requireGamify } from '@/lib/gamify-http';
import type { RedemptionAction } from '@/lib/gamify-core';

const ACTIONS = ['approve', 'deliver', 'reject', 'cancel'];

/** Holat: approve / deliver / reject / cancel (rad etish va bekor qilish tangani qaytaradi). O'quvchi faqat o'zining kutilayotgan so'rovini bekor qila oladi. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return guarded(async () => {
    const a = await requireGamify();
    if ('res' in a) return a.res;
    const { g } = a;
    if (g.isParent || (!g.isStudent && !g.manage)) return fail("Huquq yo'q", 403);
    const body = (await req.json().catch(() => null)) as { action?: unknown } | null;
    if (typeof body?.action !== 'string' || !ACTIONS.includes(body.action)) return fail("Amal noto'g'ri", 400);
    const r = await actOnRedemption(g.centerId, id, body.action as RedemptionAction, { id: g.user.id, isStudent: g.isStudent });
    audit(g.user, { section: 'kpi', action: 'UPDATE', entityType: 'RewardRedemption', entityId: id, summary: `Sovg'a so'rovi: ${body.action} → ${r.status}` });
    return NextResponse.json(r);
  });
}
