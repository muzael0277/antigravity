import { NextRequest, NextResponse, connection } from 'next/server';
import { ensureStudentCodesSafe } from '@/lib/student-code';
import { isStudentFilter, isStudentSort } from '@/lib/student-filters';
import { listStudents } from '@/lib/student-service';
import { requireAuth, serverError } from '@/lib/student-http';

/**
 * O'quvchilar ro'yxati: filtr (hammasi, faol o'qiyotgan, guruhsiz, sinov, muzlatilgan, chegirmali,
 * qarzdor, bitirgan, arxiv), qidiruv (ism, telefon, o'quvchi ID'si, teg), tartiblash va sahifalash.
 * Chiplardagi sonlar ro'yxat bilan bir xil qoida bo'yicha hisoblanadi. Balans va "Qarzdorlar"
 * filtri faqat moliya huquqi borlarga ko'rinadi.
 */
export async function GET(req: NextRequest) {
  // So'rov vaqtida bajariladi (sessiya cookie'siga bog'liq); try/catch ichida emas: Next build vaqtidagi to'xtatishni o'zi boshqaradi
  await connection();
  try {
    const auth = await requireAuth([['students', 'view']]);
    if ('res' in auth) return auth.res;
    const { centerId, access } = auth.ctx;

    const sp = new URL(req.url).searchParams;
    const rawFilter = sp.get('filter') ?? 'ALL';
    const filter = isStudentFilter(rawFilter) ? rawFilter : 'ALL';
    const rawSort = sp.get('sort') ?? 'NEW';
    const sort = isStudentSort(rawSort) ? rawSort : 'NEW';
    const canSeeBalance = access.can('finance', 'view');

    // ID'si yo'q o'quvchilarga (eski yozuvlar) ID beriladi
    await ensureStudentCodesSafe(centerId);

    // Balansni ko'ra olmaydigan foydalanuvchida balans noma'lum (null): "Qarzdorlar" filtri bo'sh chiqadi
    const result = await listStudents(
      centerId,
      {
        filter,
        q: (sp.get('q') ?? '').slice(0, 100),
        sort,
        page: sp.get('page'),
        pageSize: sp.get('pageSize'),
        branchId: sp.get('branchId') || null,
        tag: (sp.get('tag') ?? '').slice(0, 40) || null,
      },
      canSeeBalance
    );
    return NextResponse.json({ ...result, filter, sort, canSeeBalance });
  } catch (error) {
    return serverError('Students list', error);
  }
}
