import { NextRequest, NextResponse } from 'next/server';
import { fail, guarded, requireArchive } from '@/lib/archive-http';
import { isArchiveType } from '@/lib/archive-core';
import { listArchive } from '@/lib/archive-service';

/** Markaziy arxiv ro'yxati (settings:edit). ?type= bilan bitta tur */
export async function GET(req: NextRequest) {
  const a = await requireArchive();
  if ('res' in a) return a.res;
  if (!a.admin) return fail("Huquq yo'q", 403);
  const t = new URL(req.url).searchParams.get('type');
  if (t && !isArchiveType(t)) return fail("Noto'g'ri tur", 400);
  return guarded(async () => NextResponse.json(await listArchive(a.centerId, t && isArchiveType(t) ? t : undefined)));
}
