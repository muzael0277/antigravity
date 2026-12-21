import { NextRequest, NextResponse } from 'next/server';
import { audit } from '@/lib/audit';
import { parseCopiesCount } from '@/lib/library-core';
import { addCopies } from '@/lib/library-service';
import { fail, guarded, requireLibrary } from '@/lib/library-http';

/** Mavjud kitobga yangi nusxalar qo'shish (shtrix/QR kodlari avtomatik: KT-000001…) */
export async function POST(req: NextRequest) {
  return guarded(async () => {
    const a = await requireLibrary();
    if ('res' in a) return a.res;
    const { l } = a;
    if (!l.manage) return fail("Huquq yo'q", 403);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body.bookId !== 'string') return fail('Kitobni tanlang', 400);
    const count = parseCopiesCount(body.count);
    if (count === null) return fail("Nusxalar soni 1–50 bo'lsin", 400);
    const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 200) : null;
    const created = await addCopies(l.centerId, body.bookId, typeof body.branchId === 'string' && body.branchId ? body.branchId : null, count, note);
    audit(l.user, { section: 'students', action: 'CREATE', entityType: 'LibraryCopy', entityId: created[0].id, summary: `Nusxa qo'shildi: ${created.map((c) => c.code).join(', ')}` });
    return NextResponse.json({ codes: created.map((c) => c.code) }, { status: 201 });
  });
}
