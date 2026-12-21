import { NextResponse } from 'next/server';
import { fail, guarded, requireArchive } from '@/lib/archive-http';
import { systemOverview } from '@/lib/archive-service';

/** Tizim holati: xotira, fon vazifalari, integratsiyalar, xabar yetkazish. Maxfiy kalitlar qaytarilmaydi */
export async function GET() {
  const a = await requireArchive();
  if ('res' in a) return a.res;
  if (!a.admin) return fail("Huquq yo'q", 403);
  return guarded(async () => NextResponse.json(await systemOverview(a.centerId)));
}
