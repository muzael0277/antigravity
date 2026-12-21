'use client';

/**
 * O'quvchining guruh amallari oynalari: guruhga qo'shish, boshqa guruhga ko'chirish, guruhdan chiqarish.
 * Narx hisoblari (proporsional to'lov, qaytarish) mavjud `billing-service` da, shu yerda faqat kiritish.
 */
import ReasonChips from '@/components/archive/ReasonChips';
import { useEffect, useState } from 'react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import { localDateString } from '@/lib/dates';
import { ErrorBox } from './parts';
import type { ProfileGroup } from './types';

export type GroupDialogKind =
  | { type: 'add' }
  | { type: 'transfer'; from?: ProfileGroup }
  | { type: 'leave'; group: ProfileGroup };

interface GroupOption {
  id: string;
  name: string;
  course: string;
  teacher: string;
  days: string;
  time: string;
  branchName: string;
  member: boolean;
}

const TITLES: Record<GroupDialogKind['type'], string> = {
  add: "Guruhga qo'shish",
  transfer: "Boshqa guruhga ko'chirish",
  leave: 'Guruhdan chiqarish',
};

export default function GroupDialogs({
  kind,
  studentId,
  currentGroups,
  onClose,
  onDone,
}: {
  kind: GroupDialogKind | null;
  studentId: string;
  currentGroups: ProfileGroup[];
  onClose: () => void;
  onDone: () => void;
}) {
  return (
    <Modal open={!!kind} title={kind ? TITLES[kind.type] : ''} onClose={onClose}>
      {kind && (
        <Body kind={kind} studentId={studentId} currentGroups={currentGroups} onClose={onClose} onDone={onDone} />
      )}
    </Modal>
  );
}

const optionLabel = (g: GroupOption) => `${g.name} — ${g.course}, ${g.days} ${g.time} (${g.branchName})`;

function Body({
  kind,
  studentId,
  currentGroups,
  onClose,
  onDone,
}: {
  kind: GroupDialogKind;
  studentId: string;
  currentGroups: ProfileGroup[];
  onClose: () => void;
  onDone: () => void;
}) {
  const needsOptions = kind.type !== 'leave';
  const [options, setOptions] = useState<{ groups: GroupOption[]; archived: boolean; error: string } | null>(null);
  const [from, setFrom] = useState(kind.type === 'transfer' ? (kind.from?.id ?? currentGroups[0]?.id ?? '') : '');
  const [to, setTo] = useState('');
  const [date, setDate] = useState(localDateString());
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!needsOptions) return;
    let alive = true;
    fetchJson<{ groups: GroupOption[]; archived: boolean; error?: string }>(`/api/students/${studentId}/group-options`).then(
      (r) => {
        if (!alive) return;
        setOptions(
          r.ok
            ? { groups: r.data.groups, archived: r.data.archived, error: '' }
            : { groups: [], archived: false, error: r.data.error || "Guruhlar ro'yxatini yuklab bo'lmadi" }
        );
      }
    );
    return () => {
      alive = false;
    };
  }, [needsOptions, studentId]);

  if (needsOptions && !options) return <p className="text-sm text-muted py-8 text-center">Yuklanmoqda...</p>;
  if (options?.error) return <ErrorBox>{options.error}</ErrorBox>;

  const free = (options?.groups ?? []).filter((g) => !g.member);
  const chosenTo = to || free[0]?.id || '';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    let r: { ok: boolean; error: string };
    if (kind.type === 'add') {
      r = await sendJson(`/api/groups/${chosenTo}/students`, 'POST', { studentId, startDate: date });
    } else if (kind.type === 'transfer') {
      r = await sendJson(`/api/groups/${from}/students`, 'POST', {
        action: 'transfer',
        studentId,
        toGroupId: chosenTo,
        date,
      });
    } else {
      r = await sendJson(
        `/api/groups/${kind.group.id}/students?studentId=${encodeURIComponent(studentId)}&lastDay=${encodeURIComponent(date)}${reason.trim() ? `&reason=${encodeURIComponent(reason.trim())}` : ''}`,
        'DELETE'
      );
    }
    setSaving(false);
    if (!r.ok) return setError(r.error);
    onDone();
    onClose();
  }

  const noTarget = needsOptions && free.length === 0;
  const dateLabel = kind.type === 'leave' ? 'Oxirgi dars kuni' : kind.type === 'transfer' ? "Ko'chirish sanasi" : "Qo'shilish sanasi";

  return (
    <form onSubmit={submit} className="space-y-4">
      {options?.archived && kind.type === 'add' && (
        <ErrorBox>Arxivdagi o&apos;quvchini guruhga qo&apos;shib bo&apos;lmaydi. Avval uni tiklang.</ErrorBox>
      )}
      {kind.type === 'leave' && (
        <p className="text-sm text-fg-2">
          <strong>{kind.group.name}</strong> guruhidan chiqariladi. Oxirgi dars kunidan keyingi to&apos;langan kunlar
          balansga qaytariladi.
        </p>
      )}
      {kind.type === 'leave' && (
        <div>
          <label htmlFor="gd-reason" className="block text-xs font-medium text-fg-2 mb-1">
            Sabab (ixtiyoriy)
          </label>
          <Input id="gd-reason" value={reason} maxLength={120} onChange={(e) => setReason(e.target.value)} />
          <ReasonChips kind="GROUP_REMOVAL" value={reason} onPick={setReason} />
        </div>
      )}
      {kind.type === 'transfer' && (
        <div>
          <label htmlFor="gd-from" className="block text-xs font-medium text-fg-2 mb-1">
            Qaysi guruhdan
          </label>
          <Select id="gd-from" value={from} onChange={(e) => setFrom(e.target.value)} required>
            {currentGroups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
        </div>
      )}
      {needsOptions && (
        <div>
          <label htmlFor="gd-to" className="block text-xs font-medium text-fg-2 mb-1">
            {kind.type === 'add' ? 'Guruh' : 'Yangi guruh'}
          </label>
          {noTarget ? (
            <p className="text-sm text-muted">Qo&apos;shish mumkin bo&apos;lgan faol guruh yo&apos;q.</p>
          ) : (
            <Select id="gd-to" value={chosenTo} onChange={(e) => setTo(e.target.value)} required>
              {free.map((g) => (
                <option key={g.id} value={g.id}>
                  {optionLabel(g)}
                </option>
              ))}
            </Select>
          )}
        </div>
      )}
      <div>
        <label htmlFor="gd-date" className="block text-xs font-medium text-fg-2 mb-1">
          {dateLabel}
        </label>
        <Input id="gd-date" type="date" value={date} required onChange={(e) => setDate(e.target.value)} />
        <p className="mt-1 text-xs text-muted">Sana bugundan ±2 oy oralig&apos;ida bo&apos;lishi kerak.</p>
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3">
        <Button variant="secondary" onClick={onClose}>
          Bekor qilish
        </Button>
        <Button
          type="submit"
          variant={kind.type === 'leave' ? 'danger' : 'primary'}
          loading={saving}
          disabled={noTarget || (kind.type === 'add' && !!options?.archived) || (kind.type === 'transfer' && !from)}
        >
          {kind.type === 'add' ? "Qo'shish" : kind.type === 'transfer' ? "Ko'chirish" : 'Chiqarish'}
        </Button>
      </div>
    </form>
  );
}
