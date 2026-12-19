'use client';

import { useState } from 'react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Field';
import { sendJson } from '@/lib/fetch-json';
import { GROUP_STATUS_LABELS, type WeeklySchedule } from '@/lib/group-schedule';
import ScheduleEditor from './ScheduleEditor';

export interface ScheduleDialogGroup {
  id: string;
  name: string;
  teacherId: string;
  schedule: WeeklySchedule;
  startDate: string | null;
  endDate: string | null;
  capacity: number | null;
  assistantTeacherId: string | null;
  academicStatus: 'PLANNED' | 'ACTIVE' | 'GRADUATED';
  memberCount: number;
}

/**
 * Guruh jadvali, sanalari, sig'imi, yordamchi o'qituvchisi va o'quv holatini tahrirlash.
 * Server o'qituvchi/xona to'qnashuvini tekshiradi va xato matnini qaytaradi.
 */
export default function GroupScheduleDialog({
  group,
  teachers,
  onClose,
  onSaved,
}: {
  group: ScheduleDialogGroup | null;
  teachers: { id: string; fullName?: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Modal open={!!group} title={group ? `Jadval va sig'im — ${group.name}` : ''} onClose={onClose} size="lg">
      {group && <Body key={group.id} group={group} teachers={teachers} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  );
}

function Body({
  group,
  teachers,
  onClose,
  onSaved,
}: {
  group: ScheduleDialogGroup;
  teachers: { id: string; fullName?: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [schedule, setSchedule] = useState<WeeklySchedule>(group.schedule);
  const [startDate, setStartDate] = useState(group.startDate ?? '');
  const [endDate, setEndDate] = useState(group.endDate ?? '');
  const [capacity, setCapacity] = useState(group.capacity != null ? String(group.capacity) : '');
  const [assistant, setAssistant] = useState(group.assistantTeacherId ?? '');
  const [status, setStatus] = useState<'PLANNED' | 'ACTIVE'>(group.academicStatus === 'PLANNED' ? 'PLANNED' : 'ACTIVE');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function save() {
    setError('');
    setSaving(true);
    const { ok, error: err } = await sendJson(`/api/groups/${group.id}`, 'PATCH', {
      schedule,
      startDate: startDate || null,
      endDate: endDate || null,
      capacity: capacity || null,
      assistantTeacherId: assistant || null,
      ...(group.academicStatus === 'GRADUATED' ? {} : { academicStatus: status }),
    });
    setSaving(false);
    if (!ok) {
      setError(err);
      return;
    }
    onSaved();
    onClose();
  }

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
          {error}
        </div>
      )}
      <div>
        <p className="text-sm font-semibold text-fg mb-2">Dars kunlari va vaqti</p>
        <ScheduleEditor value={schedule} onChange={setSchedule} idPrefix={`gs-${group.id}`} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Boshlanish sanasi">
          {(id) => <Input id={id} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />}
        </Field>
        <Field label="Tugash sanasi">
          {(id) => <Input id={id} type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />}
        </Field>
        <Field
          label="Sig'im (o'quvchilar soni)"
          hint={`Hozir ${group.memberCount} ta o'quvchi bor. Bo'sh — cheklovsiz.`}
        >
          {(id, d) => (
            <Input
              id={id}
              aria-describedby={d}
              type="number"
              min={Math.max(1, group.memberCount)}
              max={500}
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              placeholder="Cheklovsiz"
            />
          )}
        </Field>
        <Field label="Yordamchi o'qituvchi">
          {(id) => (
            <Select id={id} value={assistant} onChange={(e) => setAssistant(e.target.value)}>
              <option value="">— Yo&apos;q —</option>
              {teachers
                .filter((t) => t.id !== group.teacherId)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        {group.academicStatus !== 'GRADUATED' && (
          <Field label="Akademik holat">
            {(id) => (
              <Select id={id} value={status} onChange={(e) => setStatus(e.target.value as 'PLANNED' | 'ACTIVE')}>
                <option value="PLANNED">{GROUP_STATUS_LABELS.PLANNED}</option>
                <option value="ACTIVE">{GROUP_STATUS_LABELS.ACTIVE}</option>
              </Select>
            )}
          </Field>
        )}
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={onClose}>
          Bekor qilish
        </Button>
        <Button onClick={save} loading={saving}>
          Saqlash
        </Button>
      </div>
    </div>
  );
}
