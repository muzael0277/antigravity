'use client';

import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Printer } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { inputClass } from '@/components/ui/Field';
import { printHtml } from '@/lib/print-html';
import { qrSvg } from '@/lib/qr';
import { COPY_STATUS_LABELS, LOAN_STATE_LABELS, type LoanState } from '@/lib/library-core';

type Tab = 'catalog' | 'loans' | 'settings';
interface Book { id: string; title: string; author: string | null; isbn: string | null; category: { id: string; name: string } | null; copies: number; available: number; isActive: boolean }
interface Cat { id: string; name: string }
interface Copy { id: string; code: string; status: string; branchName: string | null }
interface BookDetail { book: Book; copies?: Copy[]; inventory: { branchName: string | null; total: number; available: number }[] }
interface Loan { id: string; title: string; code: string; dueDate: string; returnedAt: string | null; renewals: number; state: LoanState; student?: { id: string; fullName: string; studentCode: string | null } }
interface Stu { id: string; fullName: string; studentCode: string | null }
interface Branch { id: string; name: string }

async function api<T>(url: string, method = 'GET', body?: unknown): Promise<{ ok: boolean; data: T & { error?: string } }> {
  const res = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as T & { error?: string } };
}
const stateClass: Record<LoanState, string> = { OVERDUE: 'bg-danger-soft text-danger-ink', DUE_SOON: 'bg-warning-soft text-warning-ink', ACTIVE: 'bg-surface-2', RETURNED: 'bg-surface-2 text-muted' };

/** Xodim paneli: katalog (kitob, nusxa, QR yorliq), qarzlar (berish/qaytarish/uzaytirish), sozlama. Skaner klaviatura kabi kod kiritadi. */
export default function LibraryAdmin({ staff, manage, canSettings }: { staff: boolean; manage: boolean; canSettings: boolean }) {
  const [tab, setTab] = useState<Tab>('catalog');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const flash = (ok: boolean, text: string) => { if (ok) { setMsg(text); setErr(''); } else { setErr(text); setMsg(''); } };

  const [books, setBooks] = useState<Book[]>([]);
  const [cats, setCats] = useState<Cat[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [q, setQ] = useState('');
  const [detail, setDetail] = useState<BookDetail | null>(null);
  // yangi kitob
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [isbn, setIsbn] = useState('');
  const [catId, setCatId] = useState('');
  const [newCat, setNewCat] = useState('');
  const [copies, setCopies] = useState('1');
  const [branchId, setBranchId] = useState('');
  // qarzlar
  const [loans, setLoans] = useState<Loan[]>([]);
  const [counts, setCounts] = useState({ open: 0, overdue: 0, dueSoon: 0 });
  const [status, setStatus] = useState<'open' | 'overdue' | 'returned'>('open');
  const [copyCode, setCopyCode] = useState('');
  const [sq, setSq] = useState('');
  const [found, setFound] = useState<Stu[]>([]);
  const [student, setStudent] = useState<Stu | null>(null);
  const [dueDate, setDueDate] = useState('');
  const [retCode, setRetCode] = useState('');
  // sozlama
  const [days, setDays] = useState('14');
  const [maxLoans, setMaxLoans] = useState('3');

  const loadBooks = useCallback(async (query: string) => {
    const r = await api<{ items?: Book[] }>(`/api/library/books?q=${encodeURIComponent(query.trim())}`);
    if (r.ok) setBooks(r.data.items ?? []);
  }, []);
  const loadCats = useCallback(async () => { const r = await api<{ categories?: Cat[] }>('/api/library/categories'); if (r.ok) setCats(r.data.categories ?? []); }, []);
  const loadLoans = useCallback(async (st: string) => {
    const r = await api<{ items?: Loan[]; counts?: typeof counts }>(`/api/library/loans?status=${st}`);
    if (r.ok) { setLoans(r.data.items ?? []); if (r.data.counts) setCounts(r.data.counts); }
  }, []);

  useEffect(() => { const t = setTimeout(() => void loadBooks(q), 250); return () => clearTimeout(t); }, [q, loadBooks]);
  useEffect(() => {
    api<{ categories?: Cat[] }>('/api/library/categories').then((r) => { if (r.ok) setCats(r.data.categories ?? []); });
    api<{ branches?: Branch[] } | Branch[]>('/api/branches').then((r) => { const d = r.data as { branches?: Branch[] } | Branch[]; if (r.ok) setBranches(Array.isArray(d) ? d : (d.branches ?? [])); });
  }, []);
  useEffect(() => {
    if (!staff) return;
    api<{ items?: Loan[]; counts?: typeof counts }>(`/api/library/loans?status=${status}`).then((r) => { if (r.ok) { setLoans(r.data.items ?? []); if (r.data.counts) setCounts(r.data.counts); } });
  }, [status, staff]);
  useEffect(() => {
    if (!staff) return;
    api<{ config?: { loanDays: number; maxLoansPerStudent: number } }>('/api/library/settings').then((r) => { if (r.ok && r.data.config) { setDays(String(r.data.config.loanDays)); setMaxLoans(String(r.data.config.maxLoansPerStudent)); } });
  }, [staff]);

  async function run(fn: () => Promise<{ ok: boolean; data: { error?: string } }>, okText: string, after?: () => Promise<void>) {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    flash(r.ok, r.ok ? okText : (r.data.error ?? 'Xatolik'));
    if (r.ok && after) await after();
    return r.ok;
  }
  async function open(id: string) {
    const r = await api<BookDetail>(`/api/library/books/${id}`);
    if (r.ok) setDetail(r.data); else flash(false, r.data.error ?? 'Xatolik');
  }
  async function searchStudent(v: string) {
    setSq(v);
    if (v.trim().length < 2) { setFound([]); return; }
    const r = await api<{ items?: Stu[] }>(`/api/students?q=${encodeURIComponent(v.trim())}&pageSize=8`);
    if (r.ok) setFound(r.data.items ?? []);
  }
  function printLabels(list: Copy[], bookTitle: string) {
    const cells = list.map((c) => `<div class="l"><div class="q">${qrSvg(c.code, 3)}</div><div class="c">${c.code}</div><div class="t">${bookTitle.replace(/[<>&"]/g, '')}</div></div>`).join('');
    void printHtml(`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:8mm}body{font-family:sans-serif;margin:0}.g{display:grid;grid-template-columns:repeat(4,1fr);gap:4mm}.l{border:1px dashed #999;padding:2mm;text-align:center;break-inside:avoid}.q{width:26mm;margin:0 auto}.q svg{width:100%;height:auto}.c{font:bold 11pt monospace}.t{font-size:8pt;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}</style></head><body><div class="g">${cells}</div></body></html>`, { widthMm: 210, heightMm: 297 });
  }

  const tabs: { id: Tab; label: string; show: boolean }[] = [
    { id: 'catalog', label: 'Katalog', show: true },
    { id: 'loans', label: 'Qarzlar', show: staff },
    { id: 'settings', label: 'Sozlama', show: staff },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="Kutubxona" description="Kitoblar, nusxalar, berish va qaytarish" icon={<BookOpen className="w-5 h-5" />} />
      <div role="tablist" className="flex gap-1 border-b border-border">
        {tabs.filter((t) => t.show).map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`px-3 py-2 text-sm ${tab === t.id ? 'border-b-2 border-primary font-medium' : 'text-muted'}`}>
            {t.label}{t.id === 'loans' && counts.overdue > 0 ? ` (${counts.overdue} kechikkan)` : ''}
          </button>
        ))}
      </div>
      {err && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger-ink">{err}</p>}
      {msg && <p role="status" className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success-ink">{msg}</p>}

      {tab === 'catalog' && (
        <div className="space-y-3">
          {manage && (
            <Card className="space-y-2 p-4">
              <h2 className="font-semibold">Yangi kitob</h2>
              <div className="grid gap-2 sm:grid-cols-3">
                <input aria-label="Kitob nomi" className={inputClass} placeholder="Nomi" value={title} onChange={(e) => setTitle(e.target.value)} />
                <input aria-label="Muallif" className={inputClass} placeholder="Muallif" value={author} onChange={(e) => setAuthor(e.target.value)} />
                <input aria-label="ISBN" className={inputClass} placeholder="ISBN (ixtiyoriy)" value={isbn} onChange={(e) => setIsbn(e.target.value)} />
                <select aria-label="Kategoriya" className={inputClass} value={catId} onChange={(e) => setCatId(e.target.value)}>
                  <option value="">Kategoriyasiz</option>
                  {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <select aria-label="Filial" className={inputClass} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                  <option value="">Filialsiz</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
                <input aria-label="Nusxalar soni" type="number" min={0} max={50} className={inputClass} value={copies} onChange={(e) => setCopies(e.target.value)} />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button loading={busy} disabled={!title.trim()} onClick={() => void run(() => api('/api/library/books', 'POST', { title, author, isbn, categoryId: catId || undefined, branchId: branchId || undefined, copies: Number(copies) }), "Kitob qo'shildi", async () => { setTitle(''); setAuthor(''); setIsbn(''); await loadBooks(q); })}>Qo&apos;shish</Button>
                <input aria-label="Yangi kategoriya" className={`${inputClass} w-48`} placeholder="Yangi kategoriya" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
                <Button variant="ghost" disabled={!newCat.trim()} onClick={() => void run(() => api('/api/library/categories', 'POST', { name: newCat }), "Kategoriya qo'shildi", async () => { setNewCat(''); await loadCats(); })}>Kategoriya qo&apos;shish</Button>
              </div>
            </Card>
          )}
          <input aria-label="Kitob qidirish" className={inputClass} placeholder="Nom, muallif yoki ISBN bo'yicha qidirish" value={q} onChange={(e) => setQ(e.target.value)} />
          {books.length === 0 ? <EmptyState title="Kitob yo'q" description="Birinchi kitobni qo'shing yoki qidiruvni o'zgartiring." /> : (
            <Card className="p-2">
              <ul className="divide-y divide-border text-sm" data-testid="lib-books">
                {books.map((b) => (
                  <li key={b.id}>
                    <button className="flex w-full flex-wrap items-center justify-between gap-2 px-2 py-2 text-left hover:bg-surface-2" onClick={() => void open(b.id)}>
                      <span>{b.title}{b.author && <span className="text-muted"> — {b.author}</span>}{!b.isActive && <span className="ml-2 text-xs text-muted">(o&apos;chirilgan)</span>}</span>
                      <span className="text-xs text-muted">{b.category?.name ?? ''} · {b.available}/{b.copies} joyida</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {detail && (
            <Card className="space-y-2 p-4" data-testid="lib-detail">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">{detail.book.title}</h2>
                <div className="flex gap-2">
                  {manage && <Button size="sm" variant="ghost" onClick={() => void run(() => api('/api/library/copies', 'POST', { bookId: detail.book.id, count: 1, branchId: branchId || undefined }), 'Nusxa qo‘shildi', async () => { await open(detail.book.id); await loadBooks(q); })}>+ Nusxa</Button>}
                  {detail.copies && detail.copies.length > 0 && <Button size="sm" variant="ghost" icon={<Printer className="h-4 w-4" />} onClick={() => printLabels(detail.copies!, detail.book.title)}>QR yorliqlar</Button>}
                  {manage && <Button size="sm" variant="ghost" onClick={() => void run(() => api(`/api/library/books/${detail.book.id}`, 'PATCH', { isActive: !detail.book.isActive }), detail.book.isActive ? 'Katalogdan olindi' : 'Katalogga qaytarildi', async () => { await open(detail.book.id); await loadBooks(q); })}>{detail.book.isActive ? 'Katalogdan olish' : 'Qaytarish'}</Button>}
                </div>
              </div>
              <p className="text-sm text-muted">Filiallar: {detail.inventory.map((i) => `${i.branchName ?? 'Filialsiz'} ${i.available}/${i.total}`).join(' · ') || '—'}</p>
              {detail.copies && (
                <ul className="grid gap-1 text-sm sm:grid-cols-2">
                  {detail.copies.map((c) => <li key={c.id} className="flex justify-between rounded border border-border px-2 py-1"><span className="font-mono">{c.code}</span><span className="text-muted">{COPY_STATUS_LABELS[c.status] ?? c.status}{c.branchName ? ` · ${c.branchName}` : ''}</span></li>)}
                </ul>
              )}
            </Card>
          )}
        </div>
      )}

      {tab === 'loans' && staff && (
        <div className="space-y-3">
          {manage && (
            <div className="grid gap-3 lg:grid-cols-2">
              <Card className="space-y-2 p-4">
                <h2 className="font-semibold">Kitob berish</h2>
                <input aria-label="Nusxa kodi" className={inputClass} placeholder="Nusxa kodi (skanerlang yoki yozing): KT-000001" value={copyCode} onChange={(e) => setCopyCode(e.target.value)} />
                <input aria-label="O'quvchi qidirish" className={inputClass} placeholder="O'quvchi ismi yoki ID" value={sq} onChange={(e) => void searchStudent(e.target.value)} />
                {found.length > 0 && <ul className="rounded-lg border border-border text-sm">{found.map((f) => <li key={f.id}><button className="w-full px-3 py-1.5 text-left hover:bg-surface-2" onClick={() => { setStudent(f); setSq(''); setFound([]); }}>{f.fullName} <span className="text-xs text-muted">{f.studentCode}</span></button></li>)}</ul>}
                {student && <p className="text-sm" data-testid="picked-student">O&apos;quvchi: <b>{student.fullName}</b> <button className="text-muted" aria-label="Olib tashlash" onClick={() => setStudent(null)}>×</button></p>}
                <input aria-label="Qaytarish sanasi" type="date" className={inputClass} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                <Button loading={busy} disabled={!copyCode.trim() || !student} onClick={() => void run(() => api('/api/library/loans', 'POST', { copy: copyCode, studentId: student!.id, dueDate: dueDate || undefined }), 'Kitob berildi', async () => { setCopyCode(''); setStudent(null); await loadLoans(status); await loadBooks(q); })}>Berish</Button>
              </Card>
              <Card className="space-y-2 p-4">
                <h2 className="font-semibold">Tez qaytarish</h2>
                <input aria-label="Qaytarish kodi" className={inputClass} placeholder="Nusxa kodi" value={retCode} onChange={(e) => setRetCode(e.target.value)} />
                <Button loading={busy} disabled={!retCode.trim()} onClick={async () => {
                  const s = await api<{ loan?: { id: string } | null }>(`/api/library/copies/${encodeURIComponent(retCode.trim())}`);
                  if (!s.ok) return flash(false, s.data.error ?? 'Xatolik');
                  if (!s.data.loan) return flash(false, 'Bu nusxa berilmagan');
                  await run(() => api(`/api/library/loans/${s.data.loan!.id}`, 'PATCH', { action: 'return' }), 'Qaytarib olindi', async () => { setRetCode(''); await loadLoans(status); await loadBooks(q); });
                }}>Qaytarib olish</Button>
              </Card>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {(['open', 'overdue', 'returned'] as const).map((s) => <Button key={s} size="sm" variant={status === s ? 'primary' : 'ghost'} onClick={() => setStatus(s)}>{s === 'open' ? `Ochiq (${counts.open})` : s === 'overdue' ? `Kechikkan (${counts.overdue})` : 'Qaytarilgan'}</Button>)}
          </div>
          {loans.length === 0 ? <EmptyState title="Qarz yo'q" description="Bu bo'limda yozuv yo'q." /> : (
            <Card className="p-2">
              <ul className="divide-y divide-border text-sm" data-testid="lib-loans">
                {loans.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-2 py-2">
                    <span>{l.title} <span className="font-mono text-xs text-muted">{l.code}</span> — {l.student?.fullName} <span className="text-xs text-muted">{l.student?.studentCode}</span></span>
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-muted">{l.returnedAt ? 'Qaytarilgan' : `Muddat: ${l.dueDate}`}</span>
                      <span className={`rounded px-2 py-0.5 text-xs ${stateClass[l.state]}`}>{LOAN_STATE_LABELS[l.state]}</span>
                      {manage && !l.returnedAt && (
                        <>
                          <Button size="sm" onClick={() => void run(() => api(`/api/library/loans/${l.id}`, 'PATCH', { action: 'return' }), 'Qaytarildi', async () => { await loadLoans(status); await loadBooks(q); })}>Qaytarildi</Button>
                          {l.renewals < 2 && <Button size="sm" variant="ghost" onClick={() => void run(() => api(`/api/library/loans/${l.id}`, 'PATCH', { action: 'renew' }), 'Muddat uzaytirildi', () => loadLoans(status))}>Uzaytirish</Button>}
                          <Button size="sm" variant="ghost" onClick={() => void run(() => api(`/api/library/loans/${l.id}`, 'PATCH', { action: 'lost' }), "Yo'qolgan deb belgilandi", async () => { await loadLoans(status); await loadBooks(q); })}>Yo&apos;qolgan</Button>
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      {tab === 'settings' && staff && (
        <Card className="space-y-2 p-4">
          <h2 className="font-semibold">Berish qoidalari</h2>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label>Muddat (kun) <input aria-label="Muddat kun" type="number" min={1} max={180} disabled={!canSettings} className={`${inputClass} w-24`} value={days} onChange={(e) => setDays(e.target.value)} /></label>
            <label>Bir o&apos;quvchiga (ta) <input aria-label="Maksimal kitob" type="number" min={1} max={50} disabled={!canSettings} className={`${inputClass} w-24`} value={maxLoans} onChange={(e) => setMaxLoans(e.target.value)} /></label>
            {canSettings && <Button loading={busy} onClick={() => void run(() => api('/api/library/settings', 'PUT', { loanDays: Number(days), maxLoansPerStudent: Number(maxLoans) }), 'Saqlandi')}>Saqlash</Button>}
          </div>
          <p className="text-xs text-muted">Muddatni har qarz uchun ko&apos;pi bilan 2 marta uzaytirish mumkin. Eslatmalar Telegram orqali (o&apos;quvchi va ota-onaga) muddatdan 1 kun oldin, muddat kuni va kechikkanda yuboriladi.</p>
        </Card>
      )}
    </div>
  );
}
