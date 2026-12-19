'use client';

import { useState } from 'react';
import Link from 'next/link';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Field, Input, Select } from '@/components/ui/Field';
import { sendJson } from '@/lib/fetch-json';
import { EXCEPTION_LABELS, WEEKDAY_NAMES, weekdayOf, type ExceptionType, type Occurrence } from '@/lib/group-schedule';

export type LessonDialogMode = { kind: 'lesson'; occurrence: Occurrence } | { kind: 'extra'; date: string };

interface Named {
  id: string;
  name?: string;
  fullName?: string;
}

const STATUS_TEXT: Record<Occurrence['status'], string> = {
  SCHEDULED: 'Rejada',
  CANCELLED: 'Bekor qilingan',
  HOLIDAY: 'Bayram',
  MOVED: "Boshqa kunga ko'chirilgan",
};
const KIND_TEXT: Record<Occurrence['kind'], string> = {
  REGULAR: 'Oddiy dars',
  RESCHEDULED: "Ko'chirilgan dars",
  EXTRA: "Qo'shimcha dars",
  MAKEUP: 'Qoplash darsi',
};

/** Bitta dars tafsiloti va o'zgarishlari (bekor qilish, ko'chirish, o'rinbosar) yoki yangi qo'shimcha/qoplash darsi. */
export default function LessonDialog({
  mode,
  groups,
  teachers,
  rooms,
  canManage,
  onClose,
  onChanged,
}: {
  mode: LessonDialogMode | null;
  groups: Named[];
  teachers: Named[];
  rooms: Named[];
  canManage: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const title = !mode ? '' : mode.kind === 'extra' ? "Qo'shimcha yoki qoplash darsi" : mode.occurrence.groupName;
  return (
    <Modal open={!!mode} title={title} onClose={onClose}>
      {mode?.kind === 'lesson' && (
        <LessonBody occurrence={mode.occurrence} teachers={teachers} rooms={rooms} canManage={canManage} onClose={onClose} onChanged={onChanged} />
      )}
      {mode?.kind === 'extra' && (
        <ExtraBody date={mode.date} groups={groups} teachers={teachers} rooms={rooms} onClose={onClose} onChanged={onChanged} />
      )}
    </Modal>
  );
}

const nameOf = (list: Named[], id: string | null) => {
  if (!id) return '—';
  const x = list.find((i) => i.id === id);
  return x?.fullName ?? x?.name ?? '—';
};

function ErrorBox({ text }: { text: string }) {
  if (!text) return null;
  return (
    <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
      {text}
    </div>
  );
}

function LessonBody({
  occurrence: o,
  teachers,
  rooms,
  canManage,
  onClose,
  onChanged,
}: {
  occurrence: Occurrence;
  teachers: Named[];
  rooms: Named[];
  canManage: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [type, setType] = useState<'CANCELLED' | 'RESCHEDULED' | 'REPLACEMENT'>('CANCELLED');
  const [reason, setReason] = useState('');
  const [newDate, setNewDate] = useState('');
  const [start, setStart] = useState(o.start);
  const [end, setEnd] = useState(o.end);
  const [roomId, setRoomId] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError('');
    setBusy(true);
    const body: Record<string, unknown> = { type, date: o.date, reason: reason || undefined };
    if (type === 'RESCHEDULED') {
      body.newDate = newDate;
      body.start = start;
      body.end = end;
      if (roomId) body.roomId = roomId;
    }
    if (type === 'REPLACEMENT') body.teacherId = teacherId;
    const r = await sendJson(`/api/groups/${o.groupId}/exceptions`, 'POST', body);
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    onChanged();
    onClose();
  }

  async function removeException() {
    if (!o.exceptionId) return;
    setError('');
    setBusy(true);
    const r = await sendJson(`/api/groups/${o.groupId}/exceptions?exceptionId=${o.exceptionId}`, 'DELETE');
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    onChanged();
    onClose();
  }

  const canChange = canManage && o.status === 'SCHEDULED' && o.kind === 'REGULAR' && !o.replaced;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        <Badge tone={o.status === 'SCHEDULED' ? 'primary' : o.status === 'CANCELLED' ? 'danger' : o.status === 'HOLIDAY' ? 'warning' : 'neutral'}>
          {STATUS_TEXT[o.status]}
        </Badge>
        {o.kind !== 'REGULAR' && <Badge tone="info">{KIND_TEXT[o.kind]}</Badge>}
        {o.replaced && <Badge tone="warning">O&apos;rinbosar o&apos;qituvchi</Badge>}
      </div>
      <dl className="grid grid-cols-[8rem_1fr] gap-y-1.5 text-sm">
        <dt className="text-muted">Sana</dt>
        <dd className="text-fg">
          {o.date} ({WEEKDAY_NAMES[weekdayOf(o.date)]})
        </dd>
        <dt className="text-muted">Vaqt</dt>
        <dd className="text-fg">
          {o.start}–{o.end}
        </dd>
        <dt className="text-muted">O&apos;qituvchi</dt>
        <dd className="text-fg">{nameOf(teachers, o.teacherId)}</dd>
        {o.assistantTeacherId && (
          <>
            <dt className="text-muted">Yordamchi</dt>
            <dd className="text-fg">{nameOf(teachers, o.assistantTeacherId)}</dd>
          </>
        )}
        <dt className="text-muted">Xona</dt>
        <dd className="text-fg">{nameOf(rooms, o.roomId)}</dd>
        {o.note && (
          <>
            <dt className="text-muted">Izoh</dt>
            <dd className="text-fg">{o.note}</dd>
          </>
        )}
      </dl>
      <Link href={`/dashboard/groups/${o.groupId}`} className="inline-block text-sm font-medium text-primary-ink hover:underline">
        Guruh profilini ochish
      </Link>

      <ErrorBox text={error} />

      {canManage && o.exceptionId && (
        <Button variant="secondary" loading={busy} onClick={removeException}>
          Bu o&apos;zgarishni olib tashlash
        </Button>
      )}

      {canChange && (
        <div className="space-y-3 border-t border-border-subtle pt-3">
          <p className="text-sm font-semibold text-fg">Shu kundagi darsni o&apos;zgartirish</p>
          <Field label="Amal">
            {(id) => (
              <Select id={id} value={type} onChange={(e) => setType(e.target.value as typeof type)}>
                <option value="CANCELLED">Darsni bekor qilish</option>
                <option value="RESCHEDULED">Boshqa kunga ko&apos;chirish</option>
                <option value="REPLACEMENT">O&apos;rinbosar o&apos;qituvchi belgilash</option>
              </Select>
            )}
          </Field>
          {type === 'RESCHEDULED' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Yangi sana" required>
                {(id) => <Input id={id} type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} />}
              </Field>
              <Field label="Xona (ixtiyoriy)">
                {(id) => (
                  <Select id={id} value={roomId} onChange={(e) => setRoomId(e.target.value)}>
                    <option value="">Guruh xonasi</option>
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Boshlanish">
                {(id) => <Input id={id} type="time" value={start} onChange={(e) => setStart(e.target.value)} />}
              </Field>
              <Field label="Tugash">
                {(id) => <Input id={id} type="time" value={end} onChange={(e) => setEnd(e.target.value)} />}
              </Field>
            </div>
          )}
          {type === 'REPLACEMENT' && (
            <Field label="O'rinbosar o'qituvchi" required>
              {(id) => (
                <Select id={id} value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
                  <option value="">Tanlang…</option>
                  {teachers
                    .filter((t) => t.id !== o.teacherId)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName}
                      </option>
                    ))}
                </Select>
              )}
            </Field>
          )}
          <Field label="Sabab (ixtiyoriy)">
            {(id) => <Input id={id} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          <Button
            variant={type === 'CANCELLED' ? 'danger' : 'primary'}
            loading={busy}
            disabled={(type === 'RESCHEDULED' && !newDate) || (type === 'REPLACEMENT' && !teacherId)}
            onClick={submit}
          >
            {type === 'CANCELLED' ? 'Darsni bekor qilish' : type === 'RESCHEDULED' ? "Ko'chirish" : 'Belgilash'}
          </Button>
        </div>
      )}
    </div>
  );
}

function ExtraBody({
  date: initialDate,
  groups,
  teachers,
  rooms,
  onClose,
  onChanged,
}: {
  date: string;
  groups: Named[];
  teachers: Named[];
  rooms: Named[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [groupId, setGroupId] = useState('');
  const [type, setType] = useState<Extract<ExceptionType, 'EXTRA' | 'MAKEUP'>>('EXTRA');
  const [date, setDate] = useState(initialDate);
  const [start, setStart] = useState('15:00');
  const [end, setEnd] = useState('17:00');
  const [teacherId, setTeacherId] = useState('');
  const [roomId, setRoomId] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError('');
    setBusy(true);
    const r = await sendJson(`/api/groups/${groupId}/exceptions`, 'POST', {
      type,
      date,
      start,
      end,
      teacherId: teacherId || undefined,
      roomId: roomId || undefined,
      reason: reason || undefined,
    });
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    onChanged();
    onClose();
  }

  return (
    <div className="space-y-3">
      <ErrorBox text={error} />
      <Field label="Guruh" required>
        {(id) => (
          <Select id={id} value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">Guruhni tanlang…</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Turi">
          {(id) => (
            <Select id={id} value={type} onChange={(e) => setType(e.target.value as typeof type)}>
              <option value="EXTRA">{EXCEPTION_LABELS.EXTRA}</option>
              <option value="MAKEUP">{EXCEPTION_LABELS.MAKEUP}</option>
            </Select>
          )}
        </Field>
        <Field label="Sana" required>
          {(id) => <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        <Field label="Boshlanish">
          {(id) => <Input id={id} type="time" value={start} onChange={(e) => setStart(e.target.value)} />}
        </Field>
        <Field label="Tugash">
          {(id) => <Input id={id} type="time" value={end} onChange={(e) => setEnd(e.target.value)} />}
        </Field>
        <Field label="O'qituvchi (ixtiyoriy)">
          {(id) => (
            <Select id={id} value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
              <option value="">Guruh o&apos;qituvchisi</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.fullName}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Xona (ixtiyoriy)">
          {(id) => (
            <Select id={id} value={roomId} onChange={(e) => setRoomId(e.target.value)}>
              <option value="">Guruh xonasi</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Field label="Sabab (ixtiyoriy)">
        {(id) => <Input id={id} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />}
      </Field>
      <Button loading={busy} disabled={!groupId || !date} onClick={submit}>
        Dars qo&apos;shish
      </Button>
    </div>
  );
}
