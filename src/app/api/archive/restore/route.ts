import { NextRequest, NextResponse } from 'next/server';
import { fail, guarded, requireArchive } from '@/lib/archive-http';
import { isArchiveType } from '@/lib/archive-core';
import { restoreItem } from '@/lib/archive-service';

/** Tiklash. Tenant: id markaz doirasida qidiriladi (centerId sessiyadan) */
export async function POST(req: NextRequest) {
  const a = await requireArchive();
  if ('res' in a) return a.res;
  if (!a.admin) return fail("Huquq yo'q", 403);
  const body = (await req.json().catch(() => null)) as { type?: unknown; id?: unknown } | null;
  if (!body || !isArchiveType(body.type) || typeof body.id !== 'string' || !body.id || body.id.length > 64) return fail("Noto'g'ri so'rov", 400);
  const type = body.type;
  const id = body.id;
  return guarded(async () => NextResponse.json({ ok: true, ...(await restoreItem(a.user, a.centerId, type, id)) }));
}
