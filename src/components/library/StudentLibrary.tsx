'use client';

import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { fetchJson } from '@/lib/fetch-json';
import PageHeader from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import EmptyState from '@/components/ui/EmptyState';
import { inputClass } from '@/components/ui/Field';
import { LOAN_STATE_LABELS, type LoanState } from '@/lib/library-core';

interface Loan { id: string; title: string; author: string | null; dueDate: string; returnedAt: string | null; state: LoanState }
interface Profile { student: { fullName: string }; current: Loan[]; history: Loan[]; stats: { total: number; open: number; overdue: number } }
interface Book { id: string; title: string; author: string | null; category: { name: string } | null; copies: number; available: number }
interface Child { id: string; fullName: string }

const stateClass: Record<LoanState, string> = { OVERDUE: 'bg-danger-soft text-danger-ink', DUE_SOON: 'bg-warning-soft text-warning-ink', ACTIVE: 'bg-surface-2', RETURNED: 'bg-surface-2 text-muted' };

/** O'quvchi: qo'lidagi kitoblar, tarix, katalog. Ota-ona farzandining profilini faqat ko'radi. */
export default function StudentLibrary({ isParent }: { isParent: boolean }) {
  const [children, setChildren] = useState<Child[]>([]);
  const [childId, setChildId] = useState('me');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [books, setBooks] = useState<Book[]>([]);

  useEffect(() => {
    if (!isParent) return;
    fetchJson<{ children?: Child[] }>('/api/student/portal').then((r) => {
      const list = r.ok ? (r.data.children ?? []) : [];
      setChildren(list);
      if (list[0]) setChildId(list[0].id);
    });
  }, [isParent]);

  useEffect(() => {
    if (isParent && childId === 'me') return;
    fetchJson<Profile & { error?: string }>(`/api/library/students/${childId}`).then((r) => {
      if (r.ok) { setProfile(r.data); setErr(''); } else setErr(r.data.error ?? "Yuklab bo'lmadi");
    });
  }, [childId, isParent]);

  useEffect(() => {
    const t = setTimeout(() => {
      fetchJson<{ items?: Book[] }>(`/api/library/books?q=${encodeURIComponent(q.trim())}`).then((r) => { if (r.ok) setBooks(r.data.items ?? []); });
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const row = (l: Loan) => (
    <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 text-sm">
      <span>{l.title}{l.author && <span className="text-muted"> — {l.author}</span>}</span>
      <span className="flex items-center gap-2">
        <span className="text-xs text-muted">{l.returnedAt ? 'Qaytarildi' : `Muddat: ${l.dueDate}`}</span>
        <span className={`rounded px-2 py-0.5 text-xs ${stateClass[l.state]}`}>{LOAN_STATE_LABELS[l.state]}</span>
      </span>
    </li>
  );

  return (
    <div className="space-y-4">
      <PageHeader title="Kutubxona" description="Kitoblarim, qaytarish muddatlari va katalog" icon={<BookOpen className="w-5 h-5" />} />
      {isParent && children.length > 1 && (
        <select aria-label="Farzand" className={inputClass} value={childId} onChange={(e) => setChildId(e.target.value)}>
          {children.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
        </select>
      )}
      {err && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger-ink">{err}</p>}
      {profile && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="p-4"><p className="text-xs text-muted">Qo&apos;limdagi kitoblar</p><p className="text-2xl font-bold" data-testid="lib-open">{profile.stats.open}</p></Card>
            <Card className="p-4"><p className="text-xs text-muted">Muddati o&apos;tgan</p><p className="text-2xl font-bold">{profile.stats.overdue}</p></Card>
            <Card className="p-4"><p className="text-xs text-muted">Jami olingan</p><p className="text-2xl font-bold">{profile.stats.total}</p></Card>
          </div>
          <Card className="p-4">
            <h2 className="mb-2 font-semibold">Qo&apos;limdagi kitoblar</h2>
            {profile.current.length === 0 ? <p className="text-sm text-muted">Hozir kitob yo&apos;q</p> : <ul data-testid="lib-current">{profile.current.map(row)}</ul>}
          </Card>
          {profile.history.length > 0 && <Card className="p-4"><h2 className="mb-2 font-semibold">Tarix</h2><ul>{profile.history.map(row)}</ul></Card>}
        </>
      )}
      <Card className="space-y-3 p-4">
        <h2 className="font-semibold">Katalog</h2>
        <input aria-label="Kitob qidirish" className={inputClass} placeholder="Nom, muallif yoki ISBN" value={q} onChange={(e) => setQ(e.target.value)} />
        {books.length === 0 ? <EmptyState title="Kitob topilmadi" description="Qidiruvni o'zgartirib ko'ring." /> : (
          <ul className="divide-y divide-border text-sm" data-testid="lib-catalog">
            {books.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{b.title}{b.author && <span className="text-muted"> — {b.author}</span>}{b.category && <span className="ml-2 rounded bg-surface-2 px-2 py-0.5 text-xs">{b.category.name}</span>}</span>
                <span className={b.available > 0 ? 'text-success-ink' : 'text-muted'}>{b.available > 0 ? `${b.available} ta joyida` : 'Hozir yo‘q'}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
