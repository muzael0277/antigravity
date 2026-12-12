import { SignJWT, jwtVerify } from 'jose';
import type { Role } from '@prisma/client';

const JWT_SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET || 'fallback-secret-change-in-production'
);

export const AUTH_COOKIE_NAME = 'crm_token';

export interface SessionPayload {
  userId: string;
  role: Role;
  centerId: string | null;
}

// JWT token yaratish (7 kun amal qiladi)
export async function signToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload })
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
    return {
      userId: payload.userId as string,
      role: payload.role as Role,
      centerId: (payload.centerId as string | null) ?? null,
    };
  } catch {
    return null;
  }
}
