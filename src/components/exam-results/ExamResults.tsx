'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ClipboardList, Download, Plus, Send, Pencil, Trash2, Upload } from 'lucide-react';
import { sendJson, fetchJson } from '@/lib/fetch-json';
import PageHeader from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import EmptyState from '@/components/ui/EmptyState';
import { inputClass } from '@/components/ui/Field';
import { STATUS_LABELS, type ResultStatus } from '@/lib/score-exam-core';

interface ExamListItem {
  examiner: string | null;
  id: string;
  title: string;
  examDate: string;
  passingPercent: number;
  group: { id: string; name: string } | null;
  criteriaCount: number;
  resultsCount: number;
}
interface Criterion {
  id: string;
  name: string;
  maxPoints: number;
  weight: number;
}
interface Row {
  studentId: string;
  fullName: string;
  studentCode: string | null;
  scores: Record<string, number>;
  note: string | null;
  notifiedAt: string | null;
  total: number;
  percent: number | null;
  status: ResultStatus;
  rank: number | null;
  entered: number;
}
interface Detail {
  exam: { examiner: { id: string; fullName: string } | null; id: string; title: string; examDate: string; passingPercent: number; notes: string | null; group: { id: string; name: string } | null; criteria: Criterion[] };
  rows: Row[];
  stats: { students: number; complete: number; incomplete: number; passed: number; failed: number; average: number | null; highest: number | null; lowest: number | null; passRate: number | null; perCriterion: { id: string; average: number | null; entered: number }[] };
}
interface Perms {
  create: boolean;
  edit: boolean;
  archive: boolean;
  export: boolean;
}
interface CritDraft {
  name: string;
  maxPoints: string;
  weight: string;
}

const PRESETS: Record<string, CritDraft[]> = {
  IELTS: ['Listening', 'Reading', 'Writing', 'Speaking'].map((name) => ({ name, maxPoints: '9', weight: '1' })),
  Matematika: [
    { name: 'Nazariya', maxPoints: '30', weight: '1' },
    { name: 'Amaliy', maxPoints: '40', weight: '1' },
    { name: 'Test', maxPoints: '30', weight: '1' },
  ],
};

const statusClass: Record<ResultStatus, string> = {
  PASSED: 'text-success-ink',
  FAILED: 'text-danger-ink',
  INCOMPLETE: 'text-muted',
};

export default function ExamResults({ perms }: { perms: Perms }) {
  const [exams, setExams] = useState<ExamListItem[] | null>(null);
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [draft, setDraft] = useState<Record<string, Record<string, string>>>({});
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadList = useCallback(async () => {
    const r = await fetchJson<{ exams?: ExamListItem[]; error?: string }>('/api/scored-exams');
    if (r.ok) setExams(r.data.exams ?? []);
    else setError(r.data.error ?? "Ro'yxatni yuklab bo'lmadi");
  }, []);

  useEffect(() => {
    fetchJson<{ exams?: ExamListItem[]; error?: string }>('/api/scored-exams').then((r) => {
      if (r.ok) setExams(r.data.exams ?? []);
      else setError(r.data.error ?? "Ro'yxatni yuklab bo'lmadi");
    });
    fetchJson<{ id: string; name: string }[] | { groups?: { id: string; name: string }[] }>('/api/groups').then((r) => {
      if (!r.ok) return;
      const d = r.data;
      setGroups(Array.isArray(d) ? d : (d.groups ?? []));
    });
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    const r = await fetchJson<Detail & { error?: string }>(`/api/scored-exams/${id}`);
    if (!r.ok) {
      setError(r.data.error ?? "Imtihonni yuklab bo'lmadi");
      return;
    }
    setDetail(r.data);
    setDraft({});
    setError('');
  }, []);

  const openExam = useCallback(
    (id: string) => {
      setOpenId(id);
      void loadDetail(id);
    },
    [loadDetail]
  );

  const setCell = (studentId: string, critId: string, value: string) =>
    setDraft((d) => ({ ...d, [studentId]: { ...d[studentId], [critId]: value } }));

  const dirty = useMemo(() => Object.keys(draft).length > 0, [draft]);

  async function save() {
    if (!detail) return;
    setBusy(true);
    setMsg('');
    const results = Object.entries(draft).map(([studentId, scores]) => ({ studentId, scores }));
    const res = await fetch(`/api/scored-exams/${detail.exam.id}/results`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ results }),
    });
    const j = (await res.json().catch(() => ({}))) as { saved?: number; error?: string };
    setBusy(false);
    if (!res.ok) {
      setError(j.error ?? 'Saqlab bo\'lmadi');
      return;
    }
    setError('');
    setMsg(`${j.saved} ta natija saqlandi`);
    await loadDetail(detail.exam.id);
    void loadList();
  }

  async function notify() {
    if (!detail) return;
    setBusy(true);
    const res = await fetch(`/api/scored-exams/${detail.exam.id}/notify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const j = (await res.json().catch(() => ({}))) as { sent?: number; noChannel?: number; failed?: number; skipped?: number; error?: string };
    setBusy(false);
    if (!res.ok) return setError(j.error ?? 'Yuborib bo\'lmadi');
    const failed = j.failed ? `; yetkazilmadi: ${j.failed} (qayta bosib urinib ko'ring)` : '';
    setMsg(`Yuborildi: ${j.sent}; aloqa ma'lumoti yo'q: ${j.noChannel}; avval yuborilgan: ${j.skipped}${failed}`);
    await loadDetail(detail.exam.id);
  }

  async function importFile(file: File) {
    if (!detail) return;
    setBusy(true);
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`/api/scored-exams/${detail.exam.id}/import`, { method: 'POST', body: fd });
    const j = (await res.json().catch(() => ({}))) as { saved?: number; errors?: { line: number; error: string }[]; error?: string };
    setBusy(false);
    if (!res.ok) return setError(j.error ?? 'Yuklab bo\'lmadi');
    setError(j.errors?.length ? `Xato qatorlar: ${j.errors.slice(0, 5).map((e) => `${e.line}: ${e.error}`).join('; ')}` : '');
    setMsg(`${j.saved} ta natija yuklandi`);
    await loadDetail(detail.exam.id);
    void loadList();
  }

  async function remove() {
    if (!detail || !confirm(`"${detail.exam.title}" imtihoni va barcha natijalari o'chirilsinmi?`)) return;
    const res = await fetch(`/api/scored-exams/${detail.exam.id}`, { method: 'DELETE' });
    if (res.ok) {
      setOpenId(null);
      setDetail(null);
      void loadList();
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        icon={<ClipboardList className="w-5 h-5" />}
        title="Imtihon natijalari"
        description="Ko'p mezonli (oflayn) imtihonlar: IELTS, matematika va boshqalar. Ballar, reyting, Excel va ota-onaga xabar."
        actions={perms.create ? <Button icon={<Plus className="w-4 h-4" />} onClick={() => setCreating(true)} data-testid="new-exam">Yangi imtihon</Button> : undefined}
      />

      {error && (
        <Card role="alert" className="text-danger-ink border-danger-line">
          {error}
        </Card>
      )}

      {!openId && (
        <Card>
          {exams === null ? (
            <p className="text-sm text-muted">Yuklanmoqda…</p>
          ) : exams.length === 0 ? (
            <EmptyState title="Imtihonlar yo'q" description="«Yangi imtihon» tugmasi bilan birinchisini yarating." />
          ) : (
            <div className="relative overflow-x-auto">
              <table className="min-w-full text-sm" data-testid="exam-list">
                <thead>
                  <tr className="text-left text-xs text-muted border-b border-border">
                    <th className="py-2 pr-4">Imtihon</th>
                    <th className="py-2 pr-4">Sana</th>
                    <th className="py-2 pr-4">Guruh</th>
                    <th className="py-2 pr-4">Nazoratchi</th>
                    <th className="py-2 pr-4">Mezonlar</th>
                    <th className="py-2 pr-4">Natijalar</th>
                  </tr>
                </thead>
                <tbody>
                  {exams.map((e) => (
                    <tr key={e.id} className="border-b border-border/60">
                      <td className="py-2 pr-4">
                        <button type="button" className="font-semibold text-primary hover:underline" onClick={() => openExam(e.id)} data-testid={`exam-${e.id}`}>
                          {e.title}
                        </button>
                      </td>
                      <td className="py-2 pr-4 whitespace-nowrap">{e.examDate}</td>
                      <td className="py-2 pr-4">{e.group?.name ?? '—'}</td>
                      <td className="py-2 pr-4 whitespace-nowrap">{e.examiner ?? '—'}</td>
                      <td className="py-2 pr-4 tabular-nums">{e.criteriaCount}</td>
                      <td className="py-2 pr-4 tabular-nums">{e.resultsCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {openId && detail && (
        <Card className="space-y-4" data-testid="exam-detail">
          <div className="flex flex-wrap items-start gap-3">
            <div>
              <button type="button" className="text-xs text-primary hover:underline" onClick={() => { setOpenId(null); setDetail(null); setMsg(''); }}>
                ← Barcha imtihonlar
              </button>
              <h2 className="text-lg font-bold text-fg">{detail.exam.title}</h2>
              <p className="text-xs text-muted">
                {detail.exam.examDate} · {detail.exam.group?.name ?? 'Guruhsiz'} · o&apos;tish bali {detail.exam.passingPercent}%{detail.exam.examiner ? ` · nazoratchi: ${detail.exam.examiner.fullName}` : ''}
              </p>
            </div>
            <div className="ml-auto flex flex-wrap gap-2">
              {perms.export && (
                <>
                  <a className="inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold bg-surface border border-border text-fg-2 hover:bg-surface-2" href={`/api/scored-exams/${detail.exam.id}/export`} data-testid="exam-export">
                    <Download className="w-4 h-4" /> Excel
                  </a>
                  <a className="inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold bg-surface border border-border text-fg-2 hover:bg-surface-2" href={`/api/scored-exams/${detail.exam.id}/export?template=1`}>
                    <Download className="w-4 h-4" /> Shablon
                  </a>
                </>
              )}
              {perms.edit && (
                <>
                  <label className="inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold bg-surface border border-border text-fg-2 hover:bg-surface-2 cursor-pointer">
                    <Upload className="w-4 h-4" /> Excel yuklash
                    <input type="file" accept=".xlsx" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }} />
                  </label>
                  <Button size="sm" variant="secondary" icon={<Send className="w-4 h-4" />} onClick={notify} disabled={busy} data-testid="exam-notify">
                    Ota-onaga xabar
                  </Button>
                </>
              )}
              {perms.edit && (
                <Button size="sm" variant="secondary" icon={<Pencil className="w-4 h-4" />} onClick={() => setEditing(true)} data-testid="exam-edit">
                  Tahrirlash
                </Button>
              )}
              {perms.archive && (
                <Button size="sm" variant="danger" icon={<Trash2 className="w-4 h-4" />} onClick={remove} aria-label="Imtihonni o'chirish">
                  O&apos;chirish
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-3" data-testid="exam-stats">
            {[
              ["O'quvchilar", detail.stats.students],
              ["To'liq", detail.stats.complete],
              ["O'rtacha", detail.stats.average === null ? '—' : `${detail.stats.average}%`],
              ["Eng yuqori", detail.stats.highest === null ? '—' : `${detail.stats.highest}%`],
              ["O'tganlar", detail.stats.passRate === null ? '—' : `${detail.stats.passRate}%`],
            ].map(([k, v]) => (
              <div key={String(k)} className="rounded-xl bg-surface-2 border border-border px-3 py-2">
                <div className="text-[11px] text-muted">{k}</div>
                <div className="text-base font-bold tabular-nums">{v}</div>
              </div>
            ))}
          </div>

          {msg && <p className="text-xs text-success-ink" role="status">{msg}</p>}

          {detail.rows.length === 0 ? (
            <EmptyState title="O'quvchilar yo'q" description="Guruhda o'quvchi yo'q. Guruhga o'quvchi qo'shing yoki guruhsiz imtihonga Excel orqali natija yuklang." />
          ) : (
            <div className="relative overflow-x-auto">
              <table className="min-w-full text-sm" data-testid="exam-table">
                <thead>
                  <tr className="text-left text-xs text-muted border-b border-border">
                    <th className="py-2 pr-3">O&apos;rin</th>
                    <th className="py-2 pr-3">O&apos;quvchi</th>
                    {detail.exam.criteria.map((c) => (
                      <th key={c.id} className="py-2 pr-3 whitespace-nowrap">
                        {c.name} <span className="font-normal">/{c.maxPoints}{c.weight !== 1 ? ` ×${c.weight}` : ''}</span>
                      </th>
                    ))}
                    <th className="py-2 pr-3">Foiz</th>
                    <th className="py-2 pr-3">Natija</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.rows.map((r) => (
                    <tr key={r.studentId} className="border-b border-border/60">
                      <td className="py-1.5 pr-3 tabular-nums">{r.rank ?? '—'}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{r.fullName}</td>
                      {detail.exam.criteria.map((c) => {
                        const cur = draft[r.studentId]?.[c.id];
                        const val = cur !== undefined ? cur : r.scores[c.id] !== undefined ? String(r.scores[c.id]) : '';
                        return (
                          <td key={c.id} className="py-1 pr-3">
                            <input
                              className={`${inputClass} !w-20 !py-1`}
                              inputMode="decimal"
                              value={val}
                              disabled={!perms.edit}
                              aria-label={`${r.fullName}: ${c.name}`}
                              onChange={(e) => setCell(r.studentId, c.id, e.target.value)}
                            />
                          </td>
                        );
                      })}
                      <td className="py-1.5 pr-3 tabular-nums">{r.percent === null ? '—' : `${r.percent}%`}</td>
                      <td className={`py-1.5 pr-3 font-semibold ${statusClass[r.status]}`}>{STATUS_LABELS[r.status]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {perms.edit && detail.rows.length > 0 && (
            <div>
              <Button onClick={save} disabled={!dirty || busy} loading={busy} data-testid="exam-save">
                Saqlash
              </Button>
            </div>
          )}
        </Card>
      )}

      {creating && (
        <ExamFormModal
          groups={groups}
          canSaveTemplate={perms.create}
          onClose={() => setCreating(false)}
          onSaved={(id) => {
            setCreating(false);
            void loadList();
            openExam(id);
          }}
        />
      )}
      {editing && detail && (
        <ExamFormModal
          groups={groups}
          canSaveTemplate={perms.create}
          exam={detail.exam}
          locked={detail.rows.some((r) => Object.keys(r.scores).length > 0)}
          onClose={() => setEditing(false)}
          onSaved={(id) => {
            setEditing(false);
            void loadList();
            openExam(id);
          }}
        />
      )}
    </div>
  );
}

interface Template {
  id: string;
  name: string;
  criteria: { name: string; maxPoints: number; weight: number }[];
  canDelete: boolean;
}

function ExamFormModal({
  groups,
  canSaveTemplate,
  exam,
  locked = false,
  onClose,
  onSaved,
}: {
  groups: { id: string; name: string }[];
  canSaveTemplate: boolean;
  exam?: Detail['exam'];
  /** Ball kiritilgan: mezonlar o'zgarmaydi */
  locked?: boolean;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const [title, setTitle] = useState(exam?.title ?? '');
  const [examDate, setExamDate] = useState(exam?.examDate ?? '');
  const [groupId, setGroupId] = useState(exam?.group?.id ?? '');
  const [passing, setPassing] = useState(String(exam?.passingPercent ?? 50));
  const [criteria, setCriteria] = useState<CritDraft[]>(
    exam ? exam.criteria.map((c) => ({ name: c.name, maxPoints: String(c.maxPoints), weight: String(c.weight) })) : PRESETS.IELTS
  );
  const [examinerId, setExaminerId] = useState(exam?.examiner?.id ?? '');
  const [examiners, setExaminers] = useState<{ id: string; fullName: string }[] | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateName, setTemplateName] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadTemplates = useCallback(() => {
    fetchJson<{ templates?: Template[] }>('/api/scored-exams/templates').then((r) => {
      if (r.ok) setTemplates(r.data.templates ?? []);
    });
  }, []);
  useEffect(loadTemplates, [loadTemplates]);
  useEffect(() => {
    fetchJson<{ choose?: boolean; teachers?: { id: string; fullName: string }[] }>('/api/scored-exams/examiners').then((r) => {
      if (r.ok && r.data.choose) setExaminers(r.data.teachers ?? []);
    });
  }, []);

  async function submit() {
    setBusy(true);
    setError('');
    const res = await fetch(exam ? `/api/scored-exams/${exam.id}` : '/api/scored-exams', {
      method: exam ? 'PATCH' : 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title, examDate, groupId: groupId || null, examinerId: examiners ? examinerId : undefined, passingPercent: passing, criteria: locked ? undefined : criteria }),
    });
    const j = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
    setBusy(false);
    const id = exam?.id ?? j.id;
    if (!res.ok || !id) return setError(j.error ?? "Saqlab bo'lmadi");
    onSaved(id);
  }

  async function saveTemplate() {
    setError('');
    setNote('');
    const res = await sendJson('/api/scored-exams/templates', 'POST', { name: templateName, criteria });
    if (!res.ok) return setError(res.error || "Shablonni saqlab bo'lmadi");
    setNote(`«${templateName.trim()}» shabloni saqlandi`);
    setTemplateName('');
    loadTemplates();
  }

  async function removeTemplate(t: Template) {
    if (!window.confirm(`«${t.name}» shabloni o'chirilsinmi?`)) return;
    const res = await sendJson(`/api/scored-exams/templates/${t.id}`, 'DELETE');
    if (!res.ok) return setError(res.error || "O'chirib bo'lmadi");
    loadTemplates();
  }

  const upd = (i: number, k: keyof CritDraft, v: string) => setCriteria((c) => c.map((x, idx) => (idx === i ? { ...x, [k]: v } : x)));
  const chip = 'px-2 py-1 rounded-lg border border-border hover:bg-surface-2';

  return (
    <Modal open title={exam ? 'Imtihonni tahrirlash' : 'Yangi imtihon'} onClose={onClose} size="lg">
      <div className="space-y-3">
        <label className="text-xs font-semibold text-fg-2 flex flex-col gap-1">
          Nomi
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Imtihon nomi" />
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="text-xs font-semibold text-fg-2 flex flex-col gap-1">
            Sana
            <input type="date" className={inputClass} value={examDate} onChange={(e) => setExamDate(e.target.value)} aria-label="Imtihon sanasi" />
          </label>
          <label className="text-xs font-semibold text-fg-2 flex flex-col gap-1">
            Guruh
            <select className={inputClass} value={groupId} onChange={(e) => setGroupId(e.target.value)} aria-label="Guruh">
              <option value="">Guruhsiz</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-fg-2 flex flex-col gap-1">
            O&apos;tish bali (%)
            <input className={inputClass} value={passing} onChange={(e) => setPassing(e.target.value)} inputMode="decimal" aria-label="O'tish bali" />
          </label>
        </div>
        {examiners && (
          <label className="text-xs font-semibold text-fg-2 flex flex-col gap-1">
            Imtihon oluvchi o&apos;qituvchi (nazoratchi)
            <select className={inputClass} value={examinerId} onChange={(e) => setExaminerId(e.target.value)} aria-label="Nazoratchi o'qituvchi">
              <option value="">Tanlang</option>
              {examiners.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.fullName}
                </option>
              ))}
            </select>
          </label>
        )}
        {locked ? (
          <p className="text-xs text-muted">Ballar kiritilgan, shuning uchun mezonlarni o&apos;zgartirib bo&apos;lmaydi.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-fg-2">Mezonlar:</span>
            {Object.keys(PRESETS).map((k) => (
              <button key={k} type="button" className={chip} onClick={() => setCriteria(PRESETS[k])}>
                {k}
              </button>
            ))}
            {templates.map((t) => (
              <span key={t.id} className="inline-flex items-center rounded-lg border border-border">
                <button
                  type="button"
                  className="px-2 py-1 hover:bg-surface-2 rounded-l-lg"
                  onClick={() => setCriteria(t.criteria.map((c) => ({ name: c.name, maxPoints: String(c.maxPoints), weight: String(c.weight) })))}
                >
                  {t.name}
                </button>
                {t.canDelete && canSaveTemplate && (
                  <button type="button" className="px-1.5 py-1 text-muted hover:text-danger" aria-label={`${t.name} shablonini o'chirish`} onClick={() => removeTemplate(t)}>
                    ×
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
        {criteria.map((c, i) => (
          <div key={i} className="grid grid-cols-[1fr_5rem_5rem_2rem] gap-2 items-center">
            <input className={`${inputClass} min-w-0`} value={c.name} disabled={locked} onChange={(e) => upd(i, 'name', e.target.value)} placeholder="Mezon nomi" aria-label={`Mezon ${i + 1} nomi`} />
            <input className={`${inputClass} min-w-0`} value={c.maxPoints} disabled={locked} onChange={(e) => upd(i, 'maxPoints', e.target.value)} placeholder="Maks" inputMode="decimal" aria-label={`Mezon ${i + 1} maksimal ball`} />
            <input className={`${inputClass} min-w-0`} value={c.weight} disabled={locked} onChange={(e) => upd(i, 'weight', e.target.value)} placeholder="Vazn" inputMode="decimal" aria-label={`Mezon ${i + 1} vazni`} />
            {!locked && (
              <button type="button" aria-label="Mezonni olib tashlash" className="text-muted hover:text-danger" onClick={() => setCriteria((x) => x.filter((_, idx) => idx !== i))}>
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        ))}
        {!locked && (
          <Button size="sm" variant="secondary" onClick={() => setCriteria((x) => [...x, { name: '', maxPoints: '10', weight: '1' }])} disabled={criteria.length >= 12}>
            + Mezon qo&apos;shish
          </Button>
        )}
        {!locked && canSaveTemplate && (
          <div className="flex flex-wrap items-center gap-2">
            <input className={`${inputClass} flex-1 min-w-0`} value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder="Shablon nomi" aria-label="Shablon nomi" maxLength={40} />
            <Button size="sm" variant="secondary" onClick={saveTemplate} disabled={!templateName.trim()} data-testid="template-save">
              Shablon qilib saqlash
            </Button>
          </div>
        )}
        {note && <p role="status" className="text-xs text-success-ink">{note}</p>}
        {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Bekor qilish</Button>
          <Button onClick={submit} loading={busy} disabled={busy} data-testid="exam-create">{exam ? 'Saqlash' : 'Yaratish'}</Button>
        </div>
      </div>
    </Modal>
  );
}
