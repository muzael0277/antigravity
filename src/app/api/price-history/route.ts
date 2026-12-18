import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { listPriceChanges } from '@/lib/price-history';
import { PRICE_ENTITY_TYPES, type PriceEntityType } from '@/lib/pricing-rules';

/**
 * Kurs yoki guruh narxi o'zgarishi tarixi.
 * Ko'rish huquqi: shu bo'limda tahrirlash (narxni o'zgartira oladiganlar) yoki moliya ko'rish.
 * Markaz doim sessiyadan olinadi: boshqa markaz yozuvlari hech qachon qaytmaydi.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }

  const entityType = req.nextUrl.searchParams.get('entityType') as PriceEntityType | null;
  const entityId = (req.nextUrl.searchParams.get('entityId') || '').slice(0, 60);
  if (!entityType || !PRICE_ENTITY_TYPES.includes(entityType) || !entityId) {
    return NextResponse.json({ error: "So'rov noto'g'ri" }, { status: 400 });
  }

  const section = entityType === 'COURSE' ? 'courses' : 'groups';
  const allowed = (await can(user, section, 'edit')) || (await can(user, 'finance', 'view'));
  if (!allowed) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }

  const changes = await listPriceChanges({ centerId: user.centerId, entityType, entityId });
  return NextResponse.json({ changes });
}
