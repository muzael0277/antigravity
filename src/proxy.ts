import { NextRequest, NextResponse } from 'next/server';
import { AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS, verifyToken } from '@/lib/session';

export async function proxy(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;
  const token = req.cookies.get(AUTH_COOKIE_NAME)?.value;

  // Sessiyasi bekor qilingan (masalan, parol yangilangan) foydalanuvchi /login?expired=1 ga kelganda eski cookie tozalanadi
  if (pathname === '/login' && searchParams.get('expired') === '1') {
    const res = NextResponse.next();
    if (token) {
      res.cookies.set(AUTH_COOKIE_NAME, '', { ...AUTH_COOKIE_OPTIONS, maxAge: 0 });
    }
    return res;
  }

  const session = token ? await verifyToken(token) : null;

  const isAuthPage = pathname === '/login' || pathname === '/register';
  const isOnboarding = pathname.startsWith('/onboarding');
  const isDashboard = pathname.startsWith('/dashboard');

  // Login qilmagan foydalanuvchi himoyalangan sahifalarga kira olmaydi
  if ((isDashboard || isOnboarding) && !session) {
    return NextResponse.redirect(new URL('/login', req.url));
  }

  // Login qilgan foydalanuvchi bosh sahifa, /login yoki /register ga kirsa, kabinetiga yo'naltiriladi
  if ((pathname === '/' || isAuthPage) && session) {
    const dest = session.centerId ? '/dashboard' : '/onboarding/create-center';
    return NextResponse.redirect(new URL(dest, req.url));
  }

  // Markaz yaratmagan foydalanuvchi /dashboard ga kira olmaydi
  if (isDashboard && session && !session.centerId) {
    return NextResponse.redirect(new URL('/onboarding/create-center', req.url));
  }

  // Markazi bor foydalanuvchi qayta /onboarding ga kirmaydi
  if (isOnboarding && session && session.centerId) {
    return NextResponse.redirect(new URL('/dashboard', req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/', '/login', '/register', '/onboarding/:path*', '/dashboard/:path*'],
};
