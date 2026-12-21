import { NextRequest, NextResponse } from 'next/server';
import { brandingOf, centerBySlug } from '@/lib/miniapp-service';

/** Ochiq: kirishdan oldin ilova nomi/rangi/logosi/salomlashuvi (maxfiy ma'lumot yo'q). */
export async function GET(req: NextRequest) {
  const c = await centerBySlug(new URL(req.url).searchParams.get('markaz'));
  if (!c || c.blockedAt) return NextResponse.json({ error: 'Markaz topilmadi' }, { status: 404 });
  const { hiddenModules: _h, ...pub } = brandingOf(c);
  void _h;
  return NextResponse.json({ branding: pub });
}
