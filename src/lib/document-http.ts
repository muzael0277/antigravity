import { NextResponse } from 'next/server';
import { getCurrentUser } from './auth';
import { can } from './permissions';
import { appOrigin } from './social-auth';
import { DocumentError } from './document-service';
import { isDocKind, KIND_HOLDER, type DocKind } from './document-core';
import type { NextRequest } from 'next/server';

export const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export interface DocAuth {
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
  centerId: string;
  isTeacher: boolean;
  /** students:edit — hujjat berish */
  issue: boolean;
  /** students:view — tarix */
  view: boolean;
  /** settings:edit — shablon, logo, bekor qilish */
  admin: boolean;
  groups: boolean;
}

export async function requireDocs(): Promise<{ d: DocAuth } | { res: NextResponse }> {
  const user = await getCurrentUser();
  if (!user || !user.centerId) return { res: fail('Ruxsat berilmadi', 401) };
  if (user.role === 'STUDENT' || user.role === 'PARENT') return { res: fail("Huquq yo'q", 403) };
  const [issue, view, admin, groups] = await Promise.all([can(user, 'students', 'edit'), can(user, 'students', 'view'), can(user, 'settings', 'edit'), can(user, 'groups', 'view')]);
  return { d: { user, centerId: user.centerId, isTeacher: user.role === 'TEACHER', issue, view, admin, groups } };
}

/** Tur bo'yicha berish huquqi: davomat varag'i — guruhlarni ko'ra olgan xodim (o'qituvchi faqat o'z guruhi), qolganlari — students:edit */
export function canIssueKind(d: DocAuth, kind: DocKind): boolean {
  return KIND_HOLDER[kind] === 'group' ? d.groups : d.issue;
}
export const origin = (req: NextRequest) => appOrigin(req);
export const parseKind = (v: unknown): DocKind | null => (isDocKind(v) ? v : null);

export async function guarded(fn: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof DocumentError) return fail(e.message, e.status);
    throw e;
  }
}
