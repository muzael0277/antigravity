import { NextRequest, NextResponse } from 'next/server';
import { centerBlockedFor } from '@/lib/platform-auth';
import { appOrigin, findOrCreateSocialUser, landingPath, setSessionCookie } from '@/lib/social-auth';

function fail(req: NextRequest, code: string) {
  const res = NextResponse.redirect(new URL(`/login?error=${code}`, req.url));
  res.cookies.set('g_oauth_state', '', { path: '/api/auth/google', maxAge: 0 });
  return res;
}

/** Google qaytargan kodni tokenga almashtirib, foydalanuvchini tizimga kiritish */
export async function GET(req: NextRequest) {
  if (process.env.GOOGLE_SIGNIN_ENABLED !== '1') return fail(req, 'google_disabled');
  const { searchParams } = req.nextUrl;
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const savedState = req.cookies.get('g_oauth_state')?.value;

  if (searchParams.get('error')) return fail(req, 'google_cancelled');
  if (!code || !state || !savedState || state !== savedState) {
    return fail(req, 'google_state');
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID || '',
        client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
        redirect_uri: `${appOrigin(req)}/api/auth/google/callback`,
        grant_type: 'authorization_code',
      }),
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    });
    const tokens = await tokenRes.json();
    if (!tokenRes.ok || !tokens.access_token) {
      console.error('Google token error:', tokens.error, tokens.error_description);
      return fail(req, 'google_failed');
    }

    const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    });
    const info = await infoRes.json();
    if (!infoRes.ok || !info.sub) return fail(req, 'google_failed');

    const email =
      info.email && info.email_verified === true ? String(info.email).toLowerCase() : null;
    const user = await findOrCreateSocialUser({
      provider: 'google',
      providerId: String(info.sub),
      fullName: String(info.name || email?.split('@')[0] || 'Foydalanuvchi'),
      verifiedEmail: email,
    });
    if (!user.isActive) return fail(req, 'inactive');
    if (await centerBlockedFor(user)) return fail(req, 'center_blocked');

    const res = NextResponse.redirect(new URL(landingPath(user), req.url));
    res.cookies.set('g_oauth_state', '', { path: '/api/auth/google', maxAge: 0 });
    return setSessionCookie(res, user);
  } catch (error) {
    console.error('Google callback error:', error);
    return fail(req, 'google_failed');
  }
}
