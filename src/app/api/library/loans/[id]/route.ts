import { NextRequest, NextResponse } from 'next/server';
import { audit } from '@/lib/audit';
import { renewLoan, returnLoan } from '@/lib/library-service';
import { fail, guarded, requireLibrary } from '@/lib/library-http';

/** action: return (nusxa joyiga qaytadi) | lost (yo'qolgan deb qaytariladi) | renew (muddatni uzaytirish, ≤2 marta) */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return guarded(async () => {
    const a = await requireLibrary();
    if ('res' in a) return a.res;
    const { l } = a;
    if (!l.manage) return fail("Huquq yo'q", 403);
    const body = (await req.json().catch(() => null)) as { action?: unknown; dueDate?: unknown } | null;
    const action = body?.action;
    if (action !== 'return' && action !== 'lost' && action !== 'renew') return fail("Amal noto'g'ri", 400);
    if (action === 'renew') {
      const r = await renewLoan(l.centerId, id, body?.dueDate);
      audit(l.user, { section: 'students', action: 'UPDATE', entityType: 'LibraryLoan', entityId: id, summary: `Muddat uzaytirildi → ${r.dueDate}` });
      return NextResponse.json(r);
    }
    const r = await returnLoan(l.centerId, id, l.user.id, action === 'lost' ? 'LOST' : 'AVAILABLE');
    audit(l.user, { section: 'students', action: 'UPDATE', entityType: 'LibraryLoan', entityId: id, summary: action === 'lost' ? "Kitob yo'qolgan deb qaytarildi" : 'Kitob qaytarildi' });
    return NextResponse.json(r);
  });
}
