'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, ExternalLink, GraduationCap, Link2 } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import Modal from '@/components/ui/Modal';
import Button, { buttonClass } from '@/components/ui/Button';
import { Field, inputClass } from '@/components/ui/Field';
import {
  fromTashkentInput,
  toTashkentInput,
  type TrialGroupOption,
  type TrialItem,
  type TrialLeadOption,
  type TrialNamedOption,
  type TrialPersonOption,
} from './types';

function defaultScheduleInput(): string {
  // Hozirdan 2 soat keyingi Toshkent vaqti (soat boshiga yaxlitlangan)
  const d = new Date(Date.now() + 2 * 3600_000);
  d.setUTCMinutes(0, 0, 0);
  return toTashkentInput(d.toISOString());
}

export function TrialFormModal({
  mode,
  trial,
  fixedLead,
  leads = [],
  groups,
  teachers,
  managers = [],
  branches = [],
  courses = [],
  isAdmin = false,
  onClose,
  onSaved,
}: {
  mode: 'create' | 'edit';
  trial?: TrialItem;
  fixedLead?: { id: string; fullName: string; phone: string; courseName?: string | null; responsibleId?: string | null };
  leads?: TrialLeadOption[];
  groups: TrialGroupOption[];
  teachers: TrialPersonOption[];
  managers?: TrialPersonOption[];
  branches?: TrialNamedOption[];
  courses?: TrialNamedOption[];
  isAdmin?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [leadSearch, setLeadSearch] = useState('');
  const [leadId, setLeadId] = useState(fixedLead?.id ?? trial?.leadId ?? '');
  const [groupId, setGroupId] = useState(trial?.groupId ?? '');
  const [teacherId, setTeacherId] = useState(trial?.teacherId ?? '');
  const [branchId, setBranchId] = useState(trial?.branchId ?? '');
  const [courseName, setCourseName] = useState(
    trial?.courseName ?? fixedLead?.courseName ?? ''
  );
  const [scheduledAt, setScheduledAt] = useState(
    trial ? toTashkentInput(trial.scheduledAt) : defaultScheduleInput
  );
  const [responsibleId, setResponsibleId] = useState(
    trial?.responsibleId ?? fixedLead?.responsibleId ?? ''
  );
  const [followUpAt, setFollowUpAt] = useState(trial ? toTashkentInput(trial.followUpAt) : '');
  const [followUpNote, setFollowUpNote] = useState(trial?.followUpNote ?? '');
  const [resultNote, setResultNote] = useState(trial?.resultNote ?? '');
  const [allowPast, setAllowPast] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const filteredLeads = useMemo(() => {
    const q = leadSearch.trim().toLowerCase();
    if (!q) return leads;
    return leads.filter(
      (l) =>
        l.fullName.toLowerCase().includes(q) ||
        l.phone.toLowerCase().includes(q) ||
        (l.courseName ?? '').toLowerCase().includes(q)
    );
  }, [leads, leadSearch]);

  function onGroupChange(nextGroupId: string) {
    setGroupId(nextGroupId);
    const g = groups.find((x) => x.id === nextGroupId);
    if (g) {
      setTeacherId(g.teacherId);
      setCourseName(g.courseName);
      if (g.branchId) setBranchId(g.branchId);
    }
  }

  function onLeadChange(nextLeadId: string) {
    setLeadId(nextLeadId);
    const l = leads.find((x) => x.id === nextLeadId);
    if (l) {
      if (!courseName && l.courseName) setCourseName(l.courseName);
      if (!responsibleId && l.responsibleId) setResponsibleId(l.responsibleId);
      if (!branchId && l.branchId) setBranchId(l.branchId);
    }
  }

  useEffect(() => {
    const iso = fromTashkentInput(scheduledAt);
    if (!iso) return;
    let ignore = false;
    const sp = new URLSearchParams({ scheduledAt: iso });
    if (groupId) sp.set('groupId', groupId);
    if (teacherId) sp.set('teacherId', teacherId);
    if (trial?.id) sp.set('excludeId', trial.id);
    fetchJson<{ warnings?: string[] }>(`/api/trials/warnings?${sp.toString()}`).then(({ ok, data }) => {
      if (!ignore && ok) setWarnings(data.warnings ?? []);
    });
    return () => {
      ignore = true;
    };
  }, [scheduledAt, groupId, teacherId, trial?.id]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const schedIso = fromTashkentInput(scheduledAt);
    if (!schedIso) {
      setError('Sinov darsi sana va vaqtini kiriting');
      return;
    }
    const fuIso = followUpAt ? fromTashkentInput(followUpAt) : null;
    if (followUpAt && !fuIso) {
      setError("Keyingi bog'lanish vaqti noto'g'ri");
      return;
    }

    setBusy(true);
    if (mode === 'create') {
      const r = await sendJson('/api/trials', 'POST', {
        leadId,
        scheduledAt: schedIso,
        groupId: groupId || null,
        teacherId: teacherId || null,
        branchId: branchId || null,
        courseName: courseName.trim() || null,
        responsibleId: responsibleId || null,
        followUpAt: fuIso,
        followUpNote: fuIso ? followUpNote.trim() || null : null,
        resultNote: resultNote.trim() || null,
        ...(isAdmin && allowPast ? { allowPast: true } : {}),
      });
      setBusy(false);
      if (!r.ok) return setError(r.error);
      onSaved();
      return;
    }

    if (!trial) return;
    const body: Record<string, unknown> = {
      action: 'update',
      groupId: groupId || null,
      teacherId: teacherId || null,
      branchId: branchId || null,
      courseName: courseName.trim() || null,
      responsibleId: responsibleId || null,
      resultNote: resultNote.trim() || null,
    };
    if (scheduledAt !== toTashkentInput(trial.scheduledAt)) {
      body.scheduledAt = schedIso;
      if (isAdmin && allowPast) body.allowPast = true;
    }
    if (followUpAt !== toTashkentInput(trial.followUpAt)) {
      body.followUpAt = fuIso;
      body.followUpNote = fuIso ? followUpNote.trim() || null : null;
    } else if (followUpNote !== (trial.followUpNote ?? '')) {
      body.followUpNote = followUpNote.trim() || null;
    }

    const r = await sendJson(`/api/trials/${trial.id}`, 'PATCH', body);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onSaved();
  }

  return (
    <Modal
      open
      title={mode === 'create' ? 'Sinov darsiga yozish' : 'Sinov darsini tahrirlash'}
      onClose={onClose}
      size="lg"
    >
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <p role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
            {error}
          </p>
        )}

        {fixedLead || mode === 'edit' ? (
          <div className="p-3 rounded-xl bg-surface-2 border border-border text-sm">
            <span className="text-muted">Lid: </span>
            <b className="text-fg">{fixedLead?.fullName ?? trial?.lead.fullName}</b>{' '}
            <span className="text-fg-2">({fixedLead?.phone ?? trial?.lead.phone})</span>
          </div>
        ) : (
          <div className="space-y-2">
            <Field label="Lidni qidirish">
              {(id) => (
                <input
                  id={id}
                  type="search"
                  className={inputClass}
                  placeholder="Ism yoki telefon raqam..."
                  value={leadSearch}
                  onChange={(e) => setLeadSearch(e.target.value)}
                />
              )}
            </Field>
            <Field label="Lid" required>
              {(id) => (
                <select
                  id={id}
                  required
                  className={inputClass}
                  value={leadId}
                  onChange={(e) => onLeadChange(e.target.value)}
                >
                  <option value="">Lidni tanlang…</option>
                  {filteredLeads.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.fullName} — {l.phone}
                      {l.courseName ? ` (${l.courseName})` : ''}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Sinov sanasi va vaqti (Toshkent)" required>
            {(id) => (
              <input
                id={id}
                type="datetime-local"
                required
                className={inputClass}
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
              />
            )}
          </Field>

          <Field label="Guruh (ixtiyoriy)">
            {(id) => (
              <select id={id} className={inputClass} value={groupId} onChange={(e) => onGroupChange(e.target.value)}>
                <option value="">Guruh tanlanmagan</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.courseName}
                    {g.capacity ? `, ${g.memberCount ?? 0}/${g.capacity}` : ''})
                  </option>
                ))}
              </select>
            )}
          </Field>

          <Field label="O'qituvchi">
            {(id) => (
              <select id={id} className={inputClass} value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
                <option value="">Biriktirilmagan</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName}
                  </option>
                ))}
              </select>
            )}
          </Field>

          <Field label="Kurs">
            {(id) => (
              <input
                id={id}
                list="trial-course-list"
                className={inputClass}
                placeholder="Masalan: IELTS"
                value={courseName}
                onChange={(e) => setCourseName(e.target.value)}
              />
            )}
          </Field>

          {managers.length > 0 && (
            <Field label="Mas'ul xodim">
              {(id) => (
                <select
                  id={id}
                  className={inputClass}
                  value={responsibleId}
                  onChange={(e) => setResponsibleId(e.target.value)}
                >
                  <option value="">Belgilanmagan</option>
                  {managers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.fullName}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}

          {branches.length > 1 && (
            <Field label="Filial">
              {(id) => (
                <select id={id} className={inputClass} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                  <option value="">Avtomatik</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}

          <Field label="Keyingi bog'lanish (follow-up)">
            {(id) => (
              <input
                id={id}
                type="datetime-local"
                className={inputClass}
                value={followUpAt}
                onChange={(e) => setFollowUpAt(e.target.value)}
              />
            )}
          </Field>

          <Field label="Eslatma matni">
            {(id) => (
              <input
                id={id}
                className={inputClass}
                placeholder="Masalan: Darsdan so'ng qo'ng'iroq"
                value={followUpNote}
                onChange={(e) => setFollowUpNote(e.target.value)}
              />
            )}
          </Field>
        </div>

        <datalist id="trial-course-list">
          {courses.map((c) => (
            <option key={c.id} value={c.name} />
          ))}
        </datalist>

        <Field label="Izoh">
          {(id) => (
            <textarea
              id={id}
              rows={2}
              className={inputClass}
              value={resultNote}
              onChange={(e) => setResultNote(e.target.value)}
            />
          )}
        </Field>

        {isAdmin && (
          <label className="flex items-center gap-2 text-xs text-fg-2 cursor-pointer">
            <input
              type="checkbox"
              checked={allowPast}
              onChange={(e) => setAllowPast(e.target.checked)}
            />
            O&apos;tmishdagi sanani tuzatish sifatida kiritishga ruxsat berish (faqat admin)
          </label>
        )}

        {warnings.length > 0 && (
          <div className="p-3 rounded-xl bg-warning-soft border border-warning-line text-warning-ink text-xs space-y-1">
            <p className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" /> Jadval va sig&apos;im ogohlantirishi:
            </p>
            <ul className="list-disc pl-5 space-y-0.5">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose}>
            Bekor qilish
          </Button>
          <Button type="submit" loading={busy}>
            Saqlash
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function TrialResultModal({
  trial,
  initialStatus,
  onClose,
  onSaved,
}: {
  trial: TrialItem;
  initialStatus?: 'ATTENDED' | 'ABSENT';
  onClose: () => void;
  onSaved: () => void;
}) {
  const [status, setStatus] = useState<'ATTENDED' | 'ABSENT'>(
    initialStatus ?? (trial.status === 'ABSENT' ? 'ABSENT' : 'ATTENDED')
  );
  const [resultNote, setResultNote] = useState(trial.resultNote ?? '');
  const [followUpAt, setFollowUpAt] = useState(toTashkentInput(trial.followUpAt));
  const [followUpNote, setFollowUpNote] = useState(trial.followUpNote ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const fuIso = followUpAt ? fromTashkentInput(followUpAt) : null;
    if (followUpAt && !fuIso) {
      setError("Keyingi bog'lanish vaqti noto'g'ri");
      return;
    }
    setBusy(true);
    const body: Record<string, unknown> = {
      action: 'result',
      status,
      resultNote: resultNote.trim() || null,
    };
    if (followUpAt !== toTashkentInput(trial.followUpAt)) {
      body.followUpAt = fuIso;
      body.followUpNote = fuIso ? followUpNote.trim() || null : null;
    } else if (followUpNote !== (trial.followUpNote ?? '')) {
      body.followUpNote = followUpNote.trim() || null;
    }
    const r = await sendJson(`/api/trials/${trial.id}`, 'PATCH', body);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onSaved();
  }

  return (
    <Modal open title={`Sinov natijasi: ${trial.lead.fullName}`} onClose={onClose} size="sm">
      <form onSubmit={submit} className="space-y-3.5">
        {error && (
          <p role="alert" className="p-2.5 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
            {error}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Davomat natijasi">
          <button
            type="button"
            onClick={() => setStatus('ATTENDED')}
            aria-pressed={status === 'ATTENDED'}
            className={`px-3 py-2.5 rounded-xl border text-sm font-semibold transition cursor-pointer ${
              status === 'ATTENDED'
                ? 'bg-success-soft border-success-line text-success-ink'
                : 'bg-surface border-border text-fg-2 hover:bg-surface-2'
            }`}
          >
            Qatnashdi
          </button>
          <button
            type="button"
            onClick={() => setStatus('ABSENT')}
            aria-pressed={status === 'ABSENT'}
            className={`px-3 py-2.5 rounded-xl border text-sm font-semibold transition cursor-pointer ${
              status === 'ABSENT'
                ? 'bg-danger-soft border-danger-line text-danger-ink'
                : 'bg-surface border-border text-fg-2 hover:bg-surface-2'
            }`}
          >
            Kelmadi
          </button>
        </div>

        <Field label="Natija izohi">
          {(id) => (
            <textarea
              id={id}
              rows={2}
              className={inputClass}
              placeholder="Darajasi, taassurot yoki kelmaslik sababi..."
              value={resultNote}
              onChange={(e) => setResultNote(e.target.value)}
            />
          )}
        </Field>

        <Field label="Keyingi bog'lanish (ixtiyoriy)">
          {(id) => (
            <input
              id={id}
              type="datetime-local"
              className={inputClass}
              value={followUpAt}
              onChange={(e) => setFollowUpAt(e.target.value)}
            />
          )}
        </Field>

        {followUpAt && (
          <Field label="Eslatma matni">
            {(id) => (
              <input
                id={id}
                className={inputClass}
                value={followUpNote}
                onChange={(e) => setFollowUpNote(e.target.value)}
              />
            )}
          </Field>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose}>
            Bekor qilish
          </Button>
          <Button type="submit" loading={busy}>
            Saqlash
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function TrialConvertModal({
  trial,
  groups,
  canEnrollGroup,
  onClose,
  onConverted,
}: {
  trial: TrialItem;
  groups: TrialGroupOption[];
  canEnrollGroup: boolean;
  onClose: () => void;
  onConverted: () => void;
}) {
  const activeGroups = useMemo(
    () => groups.filter((g) => g.isActive !== false && g.academicStatus !== 'GRADUATED'),
    [groups]
  );
  const defaultGroup = useMemo(() => {
    if (!canEnrollGroup || !trial.groupId) return '';
    const g = activeGroups.find((x) => x.id === trial.groupId);
    if (!g) return '';
    if (g.capacity && (g.memberCount ?? 0) >= g.capacity) return '';
    return g.id;
  }, [canEnrollGroup, trial.groupId, activeGroups]);

  const [enrollGroupId, setEnrollGroupId] = useState(defaultGroup);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [existingMatch, setExistingMatch] = useState<{
    id: string;
    fullName: string;
    studentCode: string | null;
  } | null>(null);
  const [done, setDone] = useState<{
    linkedExisting: boolean;
    studentId: string;
    studentCode: string | null;
    password: string | null;
    enrolledGroupId: string | null;
    enrollWarning?: string;
  } | null>(null);

  async function runConvert(linkExisting: boolean) {
    setBusy(true);
    setError('');
    const r = await sendJson<{
      linkedExisting: boolean;
      studentId: string;
      studentCode: string | null;
      password: string | null;
      enrolledGroupId: string | null;
      enrollWarning?: string;
      canLinkExisting?: boolean;
      existingStudent?: { id: string; fullName: string; studentCode: string | null };
    }>(`/api/trials/${trial.id}/convert`, 'POST', {
      enrollGroupId: canEnrollGroup && enrollGroupId ? enrollGroupId : null,
      linkExisting,
    });
    setBusy(false);

    if (!r.ok) {
      if (r.data?.canLinkExisting && r.data.existingStudent) {
        setExistingMatch(r.data.existingStudent);
      }
      setError(r.error);
      return;
    }

    setDone({
      linkedExisting: r.data.linkedExisting,
      studentId: r.data.studentId,
      studentCode: r.data.studentCode,
      password: r.data.password,
      enrolledGroupId: r.data.enrolledGroupId,
      enrollWarning: r.data.enrollWarning,
    });
    onConverted();
  }

  return (
    <Modal open title="O'quvchiga aylantirish" onClose={onClose} size="sm">
      {done ? (
        <div className="space-y-4">
          <div
            role="status"
            className="p-3.5 rounded-xl bg-success-soft border border-success-line text-sm text-success-ink space-y-1.5"
          >
            <p className="font-bold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {done.linkedExisting
                ? "Sinov darsi mavjud o'quvchi hisobiga bog'landi (dublikat yaratilmadi)."
                : "Yangi o'quvchi hisobi yaratildi!"}
            </p>
            <p>
              O&apos;quvchi ID: <b>{done.studentCode ?? '—'}</b>
            </p>
            {done.password && (
              <div>
                Vaqtinchalik parol: <b className="font-mono">{done.password}</b>
                <p className="text-xs mt-1">
                  Parol faqat bir marta shu oynada ko&apos;rsatiladi: o&apos;quvchiga yetkazing.
                </p>
              </div>
            )}
          </div>

          {done.enrollWarning && (
            <p className="p-3 rounded-xl bg-warning-soft border border-warning-line text-warning-ink text-xs">
              {done.enrollWarning}
            </p>
          )}

          <div className="flex flex-wrap justify-between gap-2">
            <Link
              href={`/dashboard/students/${done.studentId}`}
              className={buttonClass('secondary', 'sm')}
            >
              <ExternalLink className="w-3.5 h-3.5" /> O&apos;quvchi profili
            </Link>
            <Button onClick={onClose}>Tayyor</Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="p-3 rounded-xl bg-surface-2 border border-border text-sm space-y-0.5">
            <p className="font-bold text-fg">{trial.lead.fullName}</p>
            <p className="text-xs text-fg-2">{trial.lead.phone}</p>
            {trial.courseName && <p className="text-xs text-primary-ink">{trial.courseName}</p>}
          </div>

          {error && (
            <p role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
              {error}
            </p>
          )}

          {canEnrollGroup && (
            <Field label="Guruhga qo'shish (ixtiyoriy)" hint="Moliyaviy hisob-kitob avtomatik yozilmaydi">
              {(id) => (
                <select
                  id={id}
                  className={inputClass}
                  value={enrollGroupId}
                  onChange={(e) => setEnrollGroupId(e.target.value)}
                >
                  <option value="">Guruhga qo&apos;shmasdan aylantirish</option>
                  {activeGroups.map((g) => {
                    const full = !!(g.capacity && (g.memberCount ?? 0) >= g.capacity);
                    return (
                      <option key={g.id} value={g.id} disabled={full}>
                        {g.name} ({g.courseName}
                        {g.capacity ? ` — ${g.memberCount ?? 0}/${g.capacity}` : ''})
                        {full ? " [to'lgan]" : ''}
                      </option>
                    );
                  })}
                </select>
              )}
            </Field>
          )}

          {existingMatch && (
            <div className="p-3 rounded-xl bg-info-soft border border-info-line text-info-ink text-xs space-y-2">
              <p>
                Markazingizda shu telefon raqamli o&apos;quvchi bor:{' '}
                <b>
                  {existingMatch.fullName}
                  {existingMatch.studentCode ? ` (${existingMatch.studentCode})` : ''}
                </b>
                . Ikkinchi hisob yaratmasdan shu o&apos;quvchiga bog&apos;lashni xohlaysizmi?
              </p>
              <Button
                size="sm"
                variant="primary"
                icon={<Link2 className="w-3.5 h-3.5" />}
                loading={busy}
                onClick={() => void runConvert(true)}
              >
                Mavjud o&apos;quvchiga bog&apos;lash
              </Button>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Bekor qilish
            </Button>
            {!existingMatch && (
              <Button
                variant="success"
                icon={<GraduationCap className="w-4 h-4" />}
                loading={busy}
                onClick={() => void runConvert(false)}
              >
                Aylantirish
              </Button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

export function TrialRejectModal({
  trial,
  reasons,
  onClose,
  onSaved,
}: {
  trial: TrialItem;
  reasons: TrialNamedOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [lostReasonId, setLostReasonId] = useState('');
  const [lostNote, setLostNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!lostReasonId && !lostNote.trim()) {
      setError('Rad etish sababini tanlang yoki izoh yozing');
      return;
    }
    setBusy(true);
    setError('');
    const r = await sendJson(`/api/trials/${trial.id}`, 'PATCH', {
      action: 'reject',
      lostReasonId: lostReasonId || null,
      lostNote: lostNote.trim() || null,
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onSaved();
  }

  return (
    <Modal open title={`Rad etish: ${trial.lead.fullName}`} onClose={onClose} size="sm">
      <form onSubmit={submit} className="space-y-3.5">
        {error && (
          <p role="alert" className="p-2.5 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
            {error}
          </p>
        )}
        <Field label="Rad etish sababi" required>
          {(id) => (
            <select
              id={id}
              className={inputClass}
              value={lostReasonId}
              onChange={(e) => setLostReasonId(e.target.value)}
            >
              <option value="">Sababni tanlang…</option>
              {reasons.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Qo'shimcha izoh (sabab tanlanmasa majburiy)">
          {(id) => (
            <input
              id={id}
              className={inputClass}
              value={lostNote}
              onChange={(e) => setLostNote(e.target.value)}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose}>
            Bekor qilish
          </Button>
          <Button type="submit" variant="danger" loading={busy} disabled={!lostReasonId && !lostNote.trim()}>
            Rad etish
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function TrialCancelModal({
  trial,
  onClose,
  onSaved,
}: {
  trial: TrialItem;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const r = await sendJson(`/api/trials/${trial.id}`, 'PATCH', {
      action: 'cancel',
      reason: reason.trim() || null,
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onSaved();
  }

  return (
    <Modal open title={`Sinovni bekor qilish: ${trial.lead.fullName}`} onClose={onClose} size="sm">
      <form onSubmit={submit} className="space-y-3.5">
        {error && (
          <p role="alert" className="p-2.5 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
            {error}
          </p>
        )}
        <p className="text-xs text-fg-2">
          Sinov darsi bekor qilinadi, lekin lid voronkada va faoliyat tarixida saqlanib qoladi.
        </p>
        <Field label="Sabab (ixtiyoriy)">
          {(id) => (
            <input
              id={id}
              className={inputClass}
              placeholder="Masalan: Boshqa kunga ko'chirish so'raldi"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose}>
            Ortga
          </Button>
          <Button type="submit" variant="danger" loading={busy}>
            Sinovni bekor qilish
          </Button>
        </div>
      </form>
    </Modal>
  );
}
