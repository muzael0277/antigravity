import { NextResponse } from 'next/server';
import { SUPERADMIN_COOKIE_NAME, SUPERADMIN_COOKIE_OPTIONS } from '@/lib/session';

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SUPERADMIN_COOKIE_NAME, '', { ...SUPERADMIN_COOKIE_OPTIONS, maxAge: 0 });
  return res;
}
