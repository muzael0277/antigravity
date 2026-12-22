import { SignJWT, jwtVerify } from 'jose';
import type { Role } from '@prisma/client';

/**
 * JWT kaliti. JWT_SECRET o'rnatilmagan bo'lsa, ochiq (hammaga ma'lum) satr
 * o'rniga maxfiy DATABASE_URL'dan hosil qilinadi — aks holda istalgan odam
 * soxta token yasab, istalgan markazga ADMIN sifatida kira olardi.
 * Production'da baribir alohida JWT_SECRET (32+ belgi) o'rnatish tavsiya etiladi.
 */
let warned = false;
function secretSource(): string {
  const explicit = process.env.JWT_SECRET;
  if (explicit && explicit.length >= 16) return explicit;
  if (!warned && process.env.NODE_ENV === 'production') {
    warned = true;
    console.error(
      "[EXXO CRM] JWT_SECRET o'rnatilmagan yoki juda qisqa. Vercel muhitiga 32+ belgili JWT_SECRET qo'shing."
    );
  }
  return `lxcrm-jwt::${process.env.DATABASE_URL || 'local-dev-only'}`;
}

const JWT_SECRET = new TextEncoder().encode(secretSource());

/** Auth cookie sozlamalari (production'da faqat HTTPS orqali yuboriladi) */
export const AUTH_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: 60 * 60 * 24 * 7,
};

export const AUTH_COOKIE_NAME = 'crm_token';

export interface SessionPayload {
  userId: string;
  role: Role;
  centerId: string | null;
  /** Sessiya versiyasi — parol yangilanganda oshiriladi va eski tokenlar bekor bo'ladi */
  sv?: number;
}

// JWT token yaratish (7 kun amal qiladi)
export async function signToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload, sv: payload.sv ?? 0 })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(JWT_SECRET);
}

// JWT tokenni tekshirish (Proxy ham shu yengil modulni ishlatadi)
export async function verifyToken(
  token: string
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);
    // Superadmin tokeni CRM sessiyasi sifatida ishlatilmasin
    if (payload.typ === SUPERADMIN_TYP || typeof payload.userId !== 'string') return null;
    return {
      userId: payload.userId as string,
      role: payload.role as Role,
      centerId: (payload.centerId as string | null) ?? null,
      sv: typeof payload.sv === 'number' ? payload.sv : 0,
    };
  } catch {
    return null;
  }
}

// ---------- Superadmin paneli (alohida sessiya) ----------

const SUPERADMIN_TYP = 'superadmin';
export const SUPERADMIN_COOKIE_NAME = 'lx_superadmin';
export const SUPERADMIN_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'strict' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: 60 * 60 * 12,
};

export interface SuperadminPayload {
  /** Telegram orqali tasdiqlangan telefon raqam */
  phone: string;
  name: string;
}

/** Superadmin sessiyasi: 12 soat, faqat Telegram orqali tasdiqlangan PLATFORM_ADMINS raqami bilan */
export async function signSuperadminToken(payload: SuperadminPayload): Promise<string> {
  return new SignJWT({ ...payload, typ: SUPERADMIN_TYP })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('12h')
    .sign(JWT_SECRET);
}

export async function verifySuperadminToken(token: string): Promise<SuperadminPayload | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);
    if (payload.typ !== SUPERADMIN_TYP || typeof payload.phone !== 'string') return null;
    return { phone: payload.phone, name: typeof payload.name === 'string' ? payload.name : 'Superadmin' };
  } catch {
    return null;
  }
}
