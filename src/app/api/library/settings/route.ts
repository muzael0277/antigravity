import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { can } from '@/lib/permissions';
import { validateLibraryInput } from '@/lib/library-core';
import { getLibraryConfig } from '@/lib/library-service';
import { fail, guarded, requireLibrary } from '@/lib/library-http';

export async function GET() {
  return guarded(async () => {
    const a = await requireLibrary();
    if ('res' in a) return a.res;
    if (!a.l.staff) return fail("Huquq yo'q", 403);
    return NextResponse.json({ config: await getLibraryConfig(a.l.centerId), canEdit: await can(a.l.user, 'settings', 'edit') });
  });
}

export async function PUT(req: NextRequest) {
  return guarded(async () => {
    const a = await requireLibrary();
    if ('res' in a) return a.res;
    if (!a.l.staff || !(await can(a.l.user, 'settings', 'edit'))) return fail("Huquq yo'q", 403);
    const v = validateLibraryInput(await req.json().catch(() => null));
    if (!v.ok) return fail(v.error, 400);
    await prisma.center.update({ where: { id: a.l.centerId }, data: { library: { loanDays: v.value.loanDays, maxLoansPerStudent: v.value.maxLoansPerStudent } } });
    audit(a.l.user, { section: 'settings', action: 'UPDATE', entityType: 'Center', entityId: a.l.centerId, summary: `Kutubxona sozlamasi: ${v.value.loanDays} kun, ${v.value.maxLoansPerStudent} ta` });
    return NextResponse.json({ config: v.value });
  });
}
