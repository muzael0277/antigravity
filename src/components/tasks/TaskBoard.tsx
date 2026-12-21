'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ListChecks, Paperclip, MessageSquare, Plus, Repeat, Users } from 'lucide-react';
import { fetchJson } from '@/lib/fetch-json';
import PageHeader from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import EmptyState from '@/components/ui/EmptyState';
import { inputClass } from '@/components/ui/Field';
import {
  PRIORITY_LABELS, RECURRENCE_LABELS, STATUS_LABELS, TASK_PRIORITIES, TASK_STATUSES, RECURRENCES,
  sortTasks, type TaskStatus,
} from '@/lib/staff-task-core';

interface TaskCard {
  id: string; title: string; status: TaskStatus; priority: string; dueDate: string | null;
  assignee: { id: string; fullName: string }; recurrence: string; overdue: boolean;
  comments: number; attachments: number; participants: number; createdAt?: string;
}
interface Meta {
  me: string; manage: boolean;
  staff: { id: string; fullName: string; role: string }[];
  groups: { id: string; name: string }[];
  students: { id: string; fullName: string; studentCode: string | null }[];
  leads: { id: string; fullName: string; phone: string }[];
}
interface Detail {
  task: {
    id: string; title: string; description: string | null; status: TaskStatus; priority: string; dueDate: string | null;
    recurrence: string; recurrenceEnd: string | null; assignee: { id: string; fullName: string };
    participants: { id: string; fullName: string }[]; leadId: string | null; studentId: string | null; groupId: string | null;
  };
  comments: { id: string; body: string; createdAt: string; userName: string }[];
  attachments: { id: string; fileName: string; fileSize: number }[];
  events: { id: string; type: string; fromStatus: string | null; toStatus: string | null; note: string | null; createdAt: string; userName: string }[];
  links: { lead: { id: string; fullName: string } | null; student: { id: string; fullName: string; studentCode: string | null } | null; group: { id: string; name: string } | null };
  can: { edit: boolean; work: boolean };
}

const prioClass: Record<string, string> = {
  URGENT: 'bg-danger-soft text-danger-ink', HIGH: 'bg-warning-soft text-warning-ink',
  MEDIUM: 'bg-surface-2 text-muted', LOW: 'bg-surface-2 text-muted',
};
const colStyle: Record<TaskStatus, string> = {
  TODO: 'border-t-slate-400', IN_PROGRESS: 'border-t-blue-500', WAITING: 'border-t-amber-500', DONE: 'border-t-emerald-500', CANCELLED: 'border-t-slate-300',
};

const emptyForm = { title: '', description: '', priority: 'MEDIUM', dueDate: '', assigneeId: '', recurrence: 'NONE', recurrenceEnd: '', groupId: '', studentId: '', leadId: '', participantIds: [] as string[] };

export default function TaskBoard() {
  const [tasks, setTasks] = useState<TaskCard[] | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [today, setToday] = useState('');
  const [mine, setMine] = useState(false);
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [showClosed, setShowClosed] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState<typeof emptyForm | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ students: Meta['students']; leads: Meta['leads'] }>({ students: [], leads: [] });
  const [detail, setDetail] = useState<Detail | null>(null);
  const [comment, setComment] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (mine) p.set('mine', '1');
    if (assigneeFilter) p.set('assigneeId', assigneeFilter);
    return p.toString();
  }, [mine, assigneeFilter]);

  const loadTasks = useCallback(async () => {
    const r = await fetchJson<{ tasks?: TaskCard[]; today?: string; error?: string }>(`/api/staff-tasks?${query}`);
    if (r.ok) { setTasks(r.data.tasks ?? []); setToday(r.data.today ?? ''); setError(''); }
    else setError(r.data.error ?? "Vazifalarni yuklab bo'lmadi");
  }, [query]);

  useEffect(() => {
    fetchJson<{ tasks?: TaskCard[]; today?: string; error?: string }>(`/api/staff-tasks?${query}`).then((r) => {
      if (r.ok) { setTasks(r.data.tasks ?? []); setToday(r.data.today ?? ''); setError(''); }
      else setError(r.data.error ?? "Vazifalarni yuklab bo'lmadi");
    });
  }, [query]);

  useEffect(() => {
    fetchJson<Meta>('/api/staff-tasks/meta').then((r) => { if (r.ok) setMeta(r.data); });
  }, []);

  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => {
      fetchJson<Meta>(`/api/staff-tasks/meta?q=${encodeURIComponent(q.trim())}`).then((r) => {
        if (r.ok) setFound({ students: r.data.students, leads: r.data.leads });
      });
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const openTask = useCallback(async (id: string) => {
    const r = await fetchJson<Detail & { error?: string }>(`/api/staff-tasks/${id}`);
    if (r.ok) { setDetail(r.data); setError(''); } else setError(r.data.error ?? "Vazifani yuklab bo'lmadi");
  }, []);

  async function changeStatus(id: string, status: TaskStatus) {
    const res = await fetch(`/api/staff-tasks/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status }) });
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) setError(j.error ?? "Holatni o'zgartirib bo'lmadi");
    await loadTasks();
    if (detail?.task.id === id) await openTask(id);
  }

  async function submitForm() {
    if (!form) return;
    setFormBusy(true);
    const body = {
      title: form.title, description: form.description || null, priority: form.priority,
      dueDate: form.dueDate || null, assigneeId: form.assigneeId || null, recurrence: form.recurrence,
      recurrenceEnd: form.recurrence === 'NONE' ? null : form.recurrenceEnd || null,
      groupId: form.groupId || null, studentId: form.studentId || null, leadId: form.leadId || null,
      participantIds: form.participantIds,
    };
    const res = await fetch('/api/staff-tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    setFormBusy(false);
    if (!res.ok) { setError(j.error ?? "Saqlab bo'lmadi"); return; }
    setForm(null); setQ(''); setError('');
    await loadTasks();
  }

  async function sendComment() {
    if (!detail || !comment.trim()) return;
    const res = await fetch(`/api/staff-tasks/${detail.task.id}/comments`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ body: comment }) });
    if (res.ok) { setComment(''); await openTask(detail.task.id); await loadTasks(); }
  }

  async function upload(file: File) {
    if (!detail) return;
    const fd = new FormData();
    fd.set('file', file);
    const res = await fetch(`/api/staff-tasks/${detail.task.id}/attachments`, { method: 'POST', body: fd });
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) setError(j.error ?? "Yuklab bo'lmadi");
    await openTask(detail.task.id); await loadTasks();
  }

  const columns = TASK_STATUSES.filter((s) => showClosed || s !== 'CANCELLED');
  const byStatus = (s: TaskStatus) => sortTasks((tasks ?? []).filter((t) => t.status === s).map((t) => ({ ...t, createdAt: t.createdAt ?? '' })));
  const overdueCount = (tasks ?? []).filter((t) => t.overdue).length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Xodim vazifalari"
        description="Xodimlar uchun vazifalar: mas'ul, muddat, ustuvorlik, izoh va fayllar"
        icon={<ListChecks className="w-5 h-5" />}
        actions={<Button icon={<Plus className="w-4 h-4" />} onClick={() => setForm({ ...emptyForm, assigneeId: meta?.me ?? '' })}>Yangi vazifa</Button>}
      />
      {error && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger-ink">{error}</p>}
      <Card className="flex flex-wrap items-center gap-3 p-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Faqat mening vazifalarim</label>
        {meta?.manage && (
          <select aria-label="Mas'ul bo'yicha filtr" className={`${inputClass} !w-auto`} value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)}>
            <option value="">Barcha xodimlar</option>
            {meta.staff.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
          </select>
        )}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Bekor qilinganlarni ko&apos;rsatish</label>
        {overdueCount > 0 && <span className="rounded-full bg-danger-soft px-2.5 py-1 text-xs font-medium text-danger-ink">Muddati o&apos;tgan: {overdueCount}</span>}
      </Card>

      {tasks && tasks.length === 0 && !query ? (
        <EmptyState title="Hozircha vazifa yo'q" description="«Yangi vazifa» tugmasi bilan birinchi vazifani yarating." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4" style={showClosed ? { gridTemplateColumns: undefined } : undefined}>
          {columns.map((s) => {
            const list = byStatus(s);
            return (
              <div
                key={s}
                data-testid={`col-${s}`}
                className={`min-h-32 rounded-xl border border-t-4 border-border bg-surface-2/50 p-2 ${colStyle[s]}`}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => { if (dragId) void changeStatus(dragId, s); setDragId(null); }}
              >
                <h3 className="mb-2 flex items-center justify-between px-1 text-sm font-semibold">{STATUS_LABELS[s]}<span className="text-xs text-muted">{list.length}</span></h3>
                <div className="space-y-2">
                  {list.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      draggable
                      onDragStart={() => setDragId(t.id)}
                      onClick={() => void openTask(t.id)}
                      className="block w-full rounded-lg border border-border bg-surface p-3 text-left text-sm shadow-sm hover:border-primary"
                    >
                      <span className="font-medium">{t.title}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                        <span className={`rounded px-1.5 py-0.5 ${prioClass[t.priority] ?? ''}`}>{PRIORITY_LABELS[t.priority as keyof typeof PRIORITY_LABELS] ?? t.priority}</span>
                        {t.dueDate && <span className={t.overdue ? 'font-medium text-danger-ink' : 'text-muted'}>{t.overdue ? 'Kechikkan: ' : ''}{t.dueDate}</span>}
                        {t.recurrence !== 'NONE' && <Repeat className="h-3 w-3 text-muted" aria-label="Takrorlanadi" />}
                      </span>
                      <span className="mt-1 flex items-center gap-3 text-xs text-muted">
                        <span>{t.assignee.fullName}</span>
                        {t.participants > 0 && <span className="inline-flex items-center gap-0.5"><Users className="h-3 w-3" />{t.participants}</span>}
                        {t.comments > 0 && <span className="inline-flex items-center gap-0.5"><MessageSquare className="h-3 w-3" />{t.comments}</span>}
                        {t.attachments > 0 && <span className="inline-flex items-center gap-0.5"><Paperclip className="h-3 w-3" />{t.attachments}</span>}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {today && <p className="text-xs text-muted">Bugun: {today} (Toshkent vaqti)</p>}

      <Modal open={!!form} title="Yangi vazifa" onClose={() => setForm(null)} size="lg">
        {form && (
          <div className="space-y-3">
            <label className="block text-sm">Nomi
              <input className={inputClass} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={200} />
            </label>
            <label className="block text-sm">Tavsif
              <textarea className={inputClass} rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">Mas&apos;ul xodim
                <select className={inputClass} value={form.assigneeId} onChange={(e) => setForm({ ...form, assigneeId: e.target.value })}>
                  {(meta?.staff ?? []).map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
                </select>
              </label>
              <label className="block text-sm">Ustuvorlik
                <select className={inputClass} value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                  {TASK_PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}
                </select>
              </label>
              <label className="block text-sm">Muddat
                <input type="date" className={inputClass} value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
              </label>
              <label className="block text-sm">Takrorlanish
                <select className={inputClass} value={form.recurrence} onChange={(e) => setForm({ ...form, recurrence: e.target.value })}>
                  {RECURRENCES.map((r) => <option key={r} value={r}>{RECURRENCE_LABELS[r]}</option>)}
                </select>
              </label>
              {form.recurrence !== 'NONE' && (
                <label className="block text-sm">Takrorlanish tugashi (ixtiyoriy)
                  <input type="date" className={inputClass} value={form.recurrenceEnd} onChange={(e) => setForm({ ...form, recurrenceEnd: e.target.value })} />
                </label>
              )}
              <label className="block text-sm">Guruh (ixtiyoriy)
                <select className={inputClass} value={form.groupId} onChange={(e) => setForm({ ...form, groupId: e.target.value })}>
                  <option value="">—</option>
                  {(meta?.groups ?? []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </label>
            </div>
            {meta?.manage && meta.staff.length > 1 && (
              <fieldset className="text-sm">
                <legend className="mb-1">Ishtirokchilar</legend>
                <div className="flex flex-wrap gap-2">
                  {meta.staff.filter((u) => u.id !== form.assigneeId).map((u) => (
                    <label key={u.id} className="flex items-center gap-1 rounded border border-border px-2 py-1">
                      <input type="checkbox" checked={form.participantIds.includes(u.id)} onChange={(e) => setForm({ ...form, participantIds: e.target.checked ? [...form.participantIds, u.id] : form.participantIds.filter((x) => x !== u.id) })} />
                      {u.fullName}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <div className="text-sm">
              <label className="block">O&apos;quvchi (qarzdor) yoki lidni bog&apos;lash — qidiring
                <input className={inputClass} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ism, kod yoki telefon (kamida 2 belgi)" />
              </label>
              {q.trim().length >= 2 && (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {found.students.map((s) => <button key={s.id} type="button" className={`rounded border px-2 py-1 text-xs ${form.studentId === s.id ? 'border-primary bg-primary-soft' : 'border-border'}`} onClick={() => setForm({ ...form, studentId: form.studentId === s.id ? '' : s.id })}>O&apos;quvchi: {s.fullName}</button>)}
                  {found.leads.map((l) => <button key={l.id} type="button" className={`rounded border px-2 py-1 text-xs ${form.leadId === l.id ? 'border-primary bg-primary-soft' : 'border-border'}`} onClick={() => setForm({ ...form, leadId: form.leadId === l.id ? '' : l.id })}>Lid: {l.fullName}</button>)}
                </div>
              )}
              {(form.studentId || form.leadId) && <p className="mt-1 text-xs text-muted">Bog&apos;langan: {form.studentId ? "o'quvchi" : ''} {form.leadId ? 'lid' : ''}</p>}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setForm(null)}>Bekor qilish</Button>
              <Button loading={formBusy} disabled={!form.title.trim()} onClick={() => void submitForm()}>Saqlash</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!detail} title={detail?.task.title ?? ''} onClose={() => setDetail(null)} size="lg">
        {detail && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Holat" className={`${inputClass} !w-auto`} value={detail.task.status} disabled={!detail.can.work} onChange={(e) => void changeStatus(detail.task.id, e.target.value as TaskStatus)}>
                {TASK_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
              </select>
              <span className={`rounded px-2 py-1 text-xs ${prioClass[detail.task.priority] ?? ''}`}>{PRIORITY_LABELS[detail.task.priority as keyof typeof PRIORITY_LABELS]}</span>
              {detail.task.dueDate && <span className="text-muted">Muddat: {detail.task.dueDate}</span>}
              {detail.task.recurrence !== 'NONE' && <span className="text-muted">{RECURRENCE_LABELS[detail.task.recurrence as keyof typeof RECURRENCE_LABELS]}</span>}
            </div>
            <p className="text-muted">Mas&apos;ul: {detail.task.assignee.fullName}{detail.task.participants.length ? ` · Ishtirokchilar: ${detail.task.participants.map((p) => p.fullName).join(', ')}` : ''}</p>
            {detail.task.description && <p className="whitespace-pre-wrap">{detail.task.description}</p>}
            {(detail.links.group || detail.links.student || detail.links.lead) && (
              <p className="text-muted">Bog&apos;langan: {[detail.links.group && `guruh ${detail.links.group.name}`, detail.links.student && `o'quvchi ${detail.links.student.fullName}`, detail.links.lead && `lid ${detail.links.lead.fullName}`].filter(Boolean).join(' · ')}</p>
            )}
            <section>
              <h4 className="mb-1 font-semibold">Fayllar</h4>
              <ul className="space-y-1">
                {detail.attachments.map((a) => <li key={a.id}><a className="text-primary underline" href={`/api/staff-tasks/${detail.task.id}/attachments/${a.id}`}>{a.fileName}</a> <span className="text-xs text-muted">({Math.round(a.fileSize / 1024)} KB)</span></li>)}
                {detail.attachments.length === 0 && <li className="text-muted">Fayl yo&apos;q</li>}
              </ul>
              {detail.can.work && <input type="file" aria-label="Fayl yuklash" className="mt-2 text-xs" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }} />}
            </section>
            <section>
              <h4 className="mb-1 font-semibold">Izohlar</h4>
              <ul className="space-y-2">
                {detail.comments.map((c) => <li key={c.id} className="rounded-lg bg-surface-2 p-2"><span className="text-xs text-muted">{c.userName} · {new Date(c.createdAt).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent' })}</span><br />{c.body}</li>)}
                {detail.comments.length === 0 && <li className="text-muted">Izoh yo&apos;q</li>}
              </ul>
              {detail.can.work && (
                <div className="mt-2 flex gap-2">
                  <input aria-label="Izoh" className={inputClass} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Izoh yozing…" maxLength={2000} />
                  <Button disabled={!comment.trim()} onClick={() => void sendComment()}>Yuborish</Button>
                </div>
              )}
            </section>
            <section>
              <h4 className="mb-1 font-semibold">Tarix</h4>
              <ul className="space-y-1 text-xs text-muted">
                {detail.events.map((e) => (
                  <li key={e.id}>{new Date(e.createdAt).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent' })} · {e.userName} · {e.type === 'CREATED' ? 'yaratdi' : e.type === 'ASSIGNED' ? 'mas\'ulni o\'zgartirdi' : e.type === 'UPDATED' ? 'tahrirladi' : `${STATUS_LABELS[e.fromStatus as TaskStatus] ?? e.fromStatus} → ${STATUS_LABELS[e.toStatus as TaskStatus] ?? e.toStatus}`}</li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </Modal>
    </div>
  );
}
