import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { audit } from '@/lib/audit';
import { CONTACT_STATUSES } from '@/lib/billing';
import { todayYmd } from '@/lib/billing-service';
import { parseContactInput } from '@/lib/debt-aging';
import { getDebtorDetail, logContact } from '@/lib/debt-collection-service';

type Ctx = { params: Promise<{ studentId: string }> };

/** Qarzdor kartochkasi: qarz tafsiloti, eski qarz, to'lovlar, bog'lanish tarixi, eslatmalar */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const user = await getCurrentUser();
  if (!user || !user.centerId) {
    return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
  }
  if (!(await can(user, 'debtors', 'view'))) {
    return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
  }
  const { studentId } = await params;
  const detail = await getDebtorDetail(user.centerId, studentId);
  if (!detail) return NextResponse.json({ error: "O'quvchi topilmadi" }, { status: 404 });
  return NextResponse.json(detail);
}

/** Yangi bog'lanishni tarixga yozish (holat, kanal, izoh, va'da, keyingi sana, mas'ul) */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.centerId) {
      return NextResponse.json({ error: 'Ruxsat berilmadi' }, { status: 401 });
    }
    if (!(await can(user, 'debtors', 'edit'))) {
      return NextResponse.json({ error: "Huquq yo'q" }, { status: 403 });
    }
    const { studentId } = await params;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const parsed = parseContactInput(body, CONTACT_STATUSES, todayYmd());
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const res = await logContact(user.centerId, user.id, studentId, parsed.data);
    if (res === null) return NextResponse.json({ error: "O'quvchi topilmadi" }, { status: 404 });
    if (res === 'BAD_RESPONSIBLE') return NextResponse.json({ error: "Mas'ul xodim noto'g'ri" }, { status: 400 });
    audit(user, {
      section: 'debtors',
      action: res.before ? 'UPDATE' : 'CREATE',
      entityType: 'DebtorContact',
      entityId: res.contact.id,
      summary: `Qarzdor bilan bog'lanish: ${res.student.fullName} (${res.note.contactStatus})`,
      before: res.before
        ? { contactStatus: res.before.contactStatus, note: res.before.note, responsibleId: res.before.responsibleId }
        : null,
      after: {
        contactStatus: res.note.contactStatus,
        channel: parsed.data.channel,
        note: parsed.data.note,
        promisedDate: res.note.promisedDate,
        nextContactAt: res.note.nextContactAt,
        responsibleId: res.note.responsibleId,
      },
    });
    return NextResponse.json({ note: res.note, contact: res.contact }, { status: 201 });
  } catch (error) {
    console.error('Debtor contact error:', error);
    return NextResponse.json({ error: 'Saqlashda xatolik' }, { status: 500 });
  }
}
