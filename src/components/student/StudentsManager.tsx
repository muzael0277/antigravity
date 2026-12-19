'use client';

/**
 * O'quvchilar ro'yxati: filtr chiplari (sonlari bilan), qidiruv, filial / teg / tartib, sahifalash.
 * Filtr va sonlar serverda bir xil qoida bilan hisoblanadi (`/api/students`). Excel import/eksport mavjud
 * `ExcelTools` orqali (xodimlar va ota-onalar uchun "Jamoa va Foydalanuvchilar" bo'limi saqlanadi).
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { GraduationCap, Plus, Settings2, Snowflake } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Tabs from '@/components/ui/Tabs';
import SearchInput, { FilterBar } from '@/components/ui/SearchInput';
import EmptyState from '@/components/ui/EmptyState';
import { Select } from '@/components/ui/Field';
import { Table, THead, TH, TD, tbodyClass, trClass, TableLoading } from '@/components/ui/Table';
import { Badge, StatusPill } from '@/components/ui/Badge';
import ExcelTools from '@/components/ExcelTools';
import { fetchJson } from '@/lib/fetch-json';
import { STUDENT_FILTERS, STUDENT_FILTER_LABELS, type StudentFilter, type StudentSort } from '@/lib/student-filters';
import { STUDENT_STATUS_LABELS } from '@/lib/student-profile';
import StudentCreateModal from './StudentCreateModal';
import CustomFieldsDialog from './CustomFieldsDialog';
import { Avatar, fmtDate, fmtMoney } from './parts';
import { STATUS_TONE, type BranchOption, type ListItem, type ListResponse } from './types';

interface Result {
  key: string;
  data: ListResponse | null;
  failed: boolean;
}

export default function StudentsManager({
  branches,
  centerName,
  canCreate,
  canManageFields,
}: {
  branches: BranchOption[];
  centerName: string;
  canCreate: boolean;
  canManageFields: boolean;
}) {
  const [filter, setFilter] = useState<StudentFilter>('ALL');
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [branchId, setBranchId] = useState('');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState<StudentSort>('NEW');
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [creating, setCreating] = useState(false);
  const [fieldsOpen, setFieldsOpen] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const key = `${filter}|${debouncedQ}|${branchId}|${tag}|${sort}|${page}|${reloadKey}`;
  useEffect(() => {
    let ignore = false;
    const sp = new URLSearchParams({ filter, sort, page: String(page) });
    if (debouncedQ) sp.set('q', debouncedQ);
    if (branchId) sp.set('branchId', branchId);
    if (tag) sp.set('tag', tag);
    fetchJson<ListResponse>(`/api/students?${sp.toString()}`).then(({ ok, data }) => {
      if (!ignore) setResult({ key, data: ok ? data : null, failed: !ok });
    });
    return () => {
      ignore = true;
    };
  }, [key, filter, sort, page, debouncedQ, branchId, tag]);

  const data = result?.data ?? null;
  const loading = !result || result.key !== key;
  const canSeeBalance = data?.canSeeBalance ?? false;
  const filters = STUDENT_FILTERS.filter((f) => f !== 'DEBTORS' || canSeeBalance || !data);
  const reload = () => setReloadKey((n) => n + 1);

  return (
    <div className="space-y-5 animate-fade-in-up">
      <PageHeader
        icon={<GraduationCap />}
        title="O'quvchilar"
        description="Markazdagi barcha o'quvchilar: o'qish holati, guruh va qarz bo'yicha filtrlash, profil va amallar."
        actions={
          <>
            {canManageFields && (
              <Button variant="secondary" icon={<Settings2 className="w-4 h-4" />} onClick={() => setFieldsOpen(true)}>
                Qo&apos;shimcha maydonlar
              </Button>
            )}
            {canCreate && (
              <Button icon={<Plus className="w-4 h-4" />} onClick={() => setCreating(true)}>
                Yangi o&apos;quvchi
              </Button>
            )}
          </>
        }
      />

      <ExcelTools
        exports={[{ label: "O'quvchilar (.xlsx)", href: '/api/excel/export?type=students' }]}
        imports={
          canCreate
            ? [{ value: 'students', label: "O'quvchilar", templateHref: '/api/excel/export?type=template&target=students' }]
            : []
        }
        onImported={reload}
      />

      <Tabs
        label="O'quvchilar filtri"
        idPrefix="students-filter"
        value={filter}
        onChange={(f) => {
          setFilter(f);
          setPage(1);
        }}
        items={filters.map((f) => ({ value: f, label: STUDENT_FILTER_LABELS[f], count: data?.counts[f] }))}
      />

      <FilterBar>
        <SearchInput
          label="O'quvchilarni qidirish"
          placeholder="Ism, telefon, ID yoki teg bo'yicha qidirish..."
          value={q}
          className="flex-1 min-w-[16rem]"
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
        {branches.length > 1 && (
          <Select
            aria-label="Filial bo'yicha filtr"
            className="sm:w-48"
            value={branchId}
            onChange={(e) => {
              setBranchId(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Barcha filiallar</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        )}
        {data && data.tags.length > 0 && (
          <Select
            aria-label="Teg bo'yicha filtr"
            className="sm:w-44"
            value={tag}
            onChange={(e) => {
              setTag(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Barcha teglar</option>
            {data.tags.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name} ({t.count})
              </option>
            ))}
          </Select>
        )}
        <Select
          aria-label="Tartiblash"
          className="sm:w-48"
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as StudentSort);
            setPage(1);
          }}
        >
          <option value="NEW">Yangilari birinchi</option>
          <option value="NAME">Ism bo&apos;yicha</option>
          {canSeeBalance && <option value="DEBT">Qarz bo&apos;yicha</option>}
        </Select>
      </FilterBar>

      {result?.failed && !loading && (
        <div role="alert" className="p-4 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
          Ro&apos;yxatni yuklab bo&apos;lmadi. Sahifani yangilang.
        </div>
      )}

      <div className={loading && data ? 'opacity-60 transition-opacity' : 'transition-opacity'} aria-busy={loading}>
        <Table minWidth={canSeeBalance ? 860 : 720} caption="O'quvchilar ro'yxati">
          <THead>
            <tr>
              <TH>O&apos;quvchi</TH>
              <TH>Telefon</TH>
              <TH>Guruhlar</TH>
              <TH>Holat</TH>
              {canSeeBalance && <TH className="text-right">Balans</TH>}
              <TH>Ro&apos;yxatdan o&apos;tgan</TH>
            </tr>
          </THead>
          <tbody className={tbodyClass}>
            {!data && loading ? (
              <TableLoading colSpan={canSeeBalance ? 6 : 5} />
            ) : !data || data.items.length === 0 ? (
              <tr>
                <td colSpan={canSeeBalance ? 6 : 5}>
                  <EmptyState
                    compact
                    title={
                      data && data.counts.ALL === 0 && !debouncedQ && !branchId && !tag
                        ? "Hozircha o'quvchilar yo'q"
                        : "Bu filtr bo'yicha o'quvchi topilmadi"
                    }
                    description={
                      data && data.counts.ALL === 0 && canCreate
                        ? "«Yangi o'quvchi» tugmasi bilan birinchi o'quvchini qo'shing."
                        : "Boshqa filtr tanlang yoki qidiruvni o'zgartiring."
                    }
                  />
                </td>
              </tr>
            ) : (
              data.items.map((s) => <Row key={s.id} s={s} canSeeBalance={canSeeBalance} />)
            )}
          </tbody>
        </Table>
      </div>

      {data && data.total > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-muted">
          <span>
            {data.total} ta o&apos;quvchi · {data.page} / {data.totalPages} sahifa
          </span>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>
              Oldingi
            </Button>
            <Button size="sm" variant="secondary" disabled={data.page >= data.totalPages} onClick={() => setPage(data.page + 1)}>
              Keyingi
            </Button>
          </div>
        </div>
      )}

      <StudentCreateModal
        open={creating}
        branches={branches}
        centerName={centerName}
        onClose={() => setCreating(false)}
        onCreated={reload}
      />
      {canManageFields && <CustomFieldsDialog open={fieldsOpen} onClose={() => setFieldsOpen(false)} />}
    </div>
  );
}

function Row({ s, canSeeBalance }: { s: ListItem; canSeeBalance: boolean }) {
  const debt = s.balance !== null && s.balance < 0;
  return (
    <tr className={`${trClass} ${s.status === 'ARCHIVED' ? 'opacity-70' : ''}`}>
      <TD>
        <div className="flex items-center gap-3 min-w-0">
          <Avatar name={s.fullName} url={s.photoUrl} />
          <div className="min-w-0">
            <Link href={`/dashboard/students/${s.id}`} className="font-medium text-fg hover:text-primary-ink hover:underline">
              {s.fullName}
            </Link>
            {s.studentCode && (
              <span className="ml-1.5 inline-flex px-1.5 py-0.5 rounded bg-surface-2 text-[11px] font-mono font-semibold text-fg-2 align-middle">
                {s.studentCode}
              </span>
            )}
            <div className="flex flex-wrap items-center gap-1 mt-0.5 text-xs text-muted">
              {s.gradeLevel && <span>{s.gradeLevel}</span>}
              {s.age !== null && <span>{s.age} yosh</span>}
              {s.branchName && <span>· {s.branchName}</span>}
              {s.tags.slice(0, 3).map((t) => (
                <Badge key={t}>{t}</Badge>
              ))}
              {s.tags.length > 3 && <span>+{s.tags.length - 3}</span>}
            </div>
          </div>
        </div>
      </TD>
      <TD className="text-fg-2 whitespace-nowrap">{s.phone || '—'}</TD>
      <TD>
        {s.groups.length === 0 ? (
          <span className="text-xs text-muted">Guruhsiz</span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {s.groups.map((g) => (
              <Badge key={g.id} tone={g.frozen ? 'info' : 'neutral'}>
                {g.frozen && <Snowflake className="w-3 h-3" aria-label="Muzlatilgan" />}
                {g.name}
              </Badge>
            ))}
          </div>
        )}
      </TD>
      <TD>
        <div className="flex flex-col items-start gap-1">
          <StatusPill tone={STATUS_TONE[s.status]}>{STUDENT_STATUS_LABELS[s.status]}</StatusPill>
          {!s.isActive && <Badge tone="warning">Hisob faol emas</Badge>}
          {s.hasDiscount && <Badge tone="primary">Chegirmali</Badge>}
        </div>
      </TD>
      {canSeeBalance && (
        <TD className="text-right whitespace-nowrap tabular-nums">
          {s.balance === null ? (
            '—'
          ) : debt ? (
            <span className="font-semibold text-danger-ink">−{fmtMoney(-s.balance)} so&apos;m</span>
          ) : s.balance > 0 ? (
            <span className="font-semibold text-success-ink">+{fmtMoney(s.balance)} so&apos;m</span>
          ) : (
            <span className="text-muted">0</span>
          )}
        </TD>
      )}
      <TD className="text-muted whitespace-nowrap">{fmtDate(s.registeredOn)}</TD>
    </tr>
  );
}
