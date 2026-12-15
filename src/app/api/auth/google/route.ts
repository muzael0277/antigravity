import { randomBytes } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { appOrigin } from '@/lib/social-auth';

/** Google orqali kirish: foydalanuvchini Google ruxsat sahifasiga yo'naltirish */
export async function GET(req: NextRequest) {
  // Google orqali kirish hozircha o'chirilgan (Telegram asosiy usul). Qayta yoqish: GOOGLE_SIGNIN_ENABLED=1
  if (process.env.GOOGLE_SIGNIN_ENABLED !== '1') {
    return NextResponse.redirect(new URL('/login?error=google_disabled', req.url));
  }
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId || !process.env.GOOGLE_CLIENT_SECRET?.trim()) {
    return NextResponse.redirect(new URL('/login?error=google_not_configured', req.url));
  }
  const state = randomBytes(24).toString('base64url');
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${appOrigin(req)}/api/auth/google/callback`,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  const res = NextResponse.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  res.cookies.set('g_oauth_state', state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth/google',
    maxAge: 600,
  });
  return res;
}
