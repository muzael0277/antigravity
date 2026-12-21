'use client';

/**
 * Holat va filial oynalari. O'quv holati (sinov / o'qiyapti / bitirgan / arxiv) hisob faolligidan (kirish huquqi)
 * alohida: bu yerda faqat o'quv holati o'zgaradi, hisob faolligi `Overview` kartasida boshqariladi.
 */
import { useState } from 'react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Select, Textarea } from '@/components/ui/Field';
import { sendJson } from '@/lib/fetch-json';
import {
  MAX_REASON_LEN,
  MIN_REASON_LEN,
  STUDENT_STATUS_LABELS,
  allowedNextStatuses,
  requiresNoGroups,
  type StudentStatusValue,
} from '@/lib/student-profile';
import ReasonChips from '@/components/archive/ReasonChips';
import { ErrorBox } from './parts';
import type { BranchOption } from './types';

export function StatusDialog({
  open,
  studentId,
  current,
  presetTo,
  groupCount,
  onClose,
  onDone,
}: {
  open: boolean;
  studentId: string;
  current: StudentStatusValue;
  /** "Arxivlash" / "Tiklash" tugmalari maqsad holatni oldindan tanlaydi */
  presetTo?: StudentStatusValue;
  groupCount: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const title = presetTo === 'ARCHIVED' ? "O'quvchini arxivlash" : current === 'ARCHIVED' ? "Arxivdan tiklash" : "O'quv holatini o'zgartirish";
  return (
    <Modal open={open} title={title} onClose={onClose}>
      {open && (
        <StatusBody
          studentId={studentId}
          current={current}
          presetTo={presetTo}
          groupCount={groupCount}
          onClose={onClose}
          onDone={onDone}
        />
      )}
    </Modal>
  );
}

function StatusBody({
  studentId,
  current,
  presetTo,
  groupCount,
  onClose,
  onDone,
}: {
  studentId: string;
  current: StudentStatusValue;
  presetTo?: StudentStatusValue;
  groupCount: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const targets = allowedNextStatuses(current);
  const [to, setTo] = useState<StudentStatusValue>(presetTo && targets.includes(presetTo) ? presetTo : (targets[0] ?? current));
  const [reason, setReason] = useState('');
  const [leaveGroups, setLeaveGroups] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const needsReason = to === 'ARCHIVED';
  const needsLeave = requiresNoGroups(to) && groupCount > 0;
  const locked = !!presetTo && targets.includes(presetTo);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (needsReason && reason.trim().length < MIN_REASON_LEN) {
      return setError(`Arxivlash sababini kiriting (kamida ${MIN_REASON_LEN} belgi)`);
    }
    if (needsLeave && !leaveGroups) {
      return setError(`O'quvchi ${groupCount} ta guruhda. "Guruhlardan chiqarish" ni belgilang yoki avval guruhlardan chiqaring`);
    }
    setSaving(true);
    const r = await sendJson(`/api/students/${studentId}/status`, 'POST', {
      status: to,
      reason: reason.trim() || undefined,
      leaveGroups: needsLeave && leaveGroups,
    });
    setSaving(false);
    if (!r.ok) return setError(r.error);
    onDone();
    onClose();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-fg-2">
        Hozirgi holat: <strong>{STUDENT_STATUS_LABELS[current]}</strong>. Hisobga kirish huquqi (faol / faol emas) bu
        amaldan o&apos;zgarmaydi.
      </p>
      <div>
        <label htmlFor="st-to" className="block text-xs font-medium text-fg-2 mb-1">
          Yangi holat
        </label>
        <Select id="st-to" value={to} disabled={locked} onChange={(e) => setTo(e.target.value as StudentStatusValue)}>
          {targets.map((s) => (
            <option key={s} value={s}>
              {STUDENT_STATUS_LABELS[s]}
            </option>
          ))}
        </Select>
      </div>
      <div>
        <label htmlFor="st-reason" className="block text-xs font-medium text-fg-2 mb-1">
          Sabab{needsReason ? <span className="text-danger-ink"> *</span> : ' (ixtiyoriy)'}
        </label>
        <Textarea
          id="st-reason"
          rows={2}
          value={reason}
          maxLength={MAX_REASON_LEN}
          required={needsReason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={needsReason ? 'Masalan: boshqa shaharga ko‘chib ketdi' : ''}
        />
        {needsReason && <ReasonChips kind="DEPARTURE" value={reason} onPick={(n) => setReason(n.slice(0, MAX_REASON_LEN))} />}
      </div>
      {needsLeave && (
        <label className="flex items-start gap-2 text-sm text-fg-2 cursor-pointer">
          <input type="checkbox" className="mt-1" checked={leaveGroups} onChange={(e) => setLeaveGroups(e.target.checked)} />
          <span>
            Guruhlardan chiqarish ({groupCount} ta). Chiqish sanasi — bugun; to&apos;langan keyingi kunlar balansga
            qaytariladi.
          </span>
        </label>
      )}
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3">
        <Button variant="secondary" onClick={onClose}>
          Bekor qilish
        </Button>
        <Button type="submit" variant={to === 'ARCHIVED' ? 'danger' : 'primary'} loading={saving} disabled={targets.length === 0}>
          {to === 'ARCHIVED' ? 'Arxivlash' : current === 'ARCHIVED' ? 'Tiklash' : 'Saqlash'}
        </Button>
      </div>
    </form>
  );
}

export function BranchDialog({
  open,
  studentId,
  currentBranchId,
  branches,
  onClose,
  onDone,
}: {
  open: boolean;
  studentId: string;
  currentBranchId: string | null;
  branches: BranchOption[];
  onClose: () => void;
  onDone: () => void;
}) {
  return (
    <Modal open={open} title="Boshqa filialga ko'chirish" onClose={onClose}>
      {open && (
        <BranchBody
          studentId={studentId}
          currentBranchId={currentBranchId}
          branches={branches}
          onClose={onClose}
          onDone={onDone}
        />
      )}
    </Modal>
  );
}

function BranchBody({
  studentId,
  currentBranchId,
  branches,
  onClose,
  onDone,
}: {
  studentId: string;
  currentBranchId: string | null;
  branches: BranchOption[];
  onClose: () => void;
  onDone: () => void;
}) {
  const options = branches.filter((b) => b.id !== currentBranchId);
  const [branchId, setBranchId] = useState(options[0]?.id ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmGroups, setConfirmGroups] = useState<string[] | null>(null);

  async function submit(confirm: boolean) {
    setSaving(true);
    setError('');
    const r = await sendJson<{ needsConfirm?: boolean; groups?: string[] }>(
      `/api/students/${studentId}/transfer-branch`,
      'POST',
      { branchId, confirm }
    );
    setSaving(false);
    if (!r.ok) {
      if (r.data.needsConfirm) setConfirmGroups(r.data.groups ?? []);
      else setError(r.error);
      return;
    }
    onDone();
    onClose();
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(confirmGroups !== null);
      }}
      className="space-y-4"
    >
      {options.length === 0 ? (
        <p className="text-sm text-muted">Markazda boshqa filial yo&apos;q.</p>
      ) : (
        <div>
          <label htmlFor="br-to" className="block text-xs font-medium text-fg-2 mb-1">
            Yangi filial
          </label>
          <Select
            id="br-to"
            value={branchId}
            onChange={(e) => {
              setBranchId(e.target.value);
              setConfirmGroups(null);
            }}
          >
            {options.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </div>
      )}
      <p className="text-xs text-muted">
        Guruhdagi a&apos;zolik, to&apos;lovlar va hisoblar o&apos;zgarmaydi: ular o&apos;z filialida qoladi, moliyaviy tarix qayta yozilmaydi.
      </p>
      {confirmGroups && (
        <div role="alert" className="p-3 rounded-xl bg-warning-soft border border-warning-line text-warning-ink text-sm">
          O&apos;quvchi boshqa filial guruhlarida: <strong>{confirmGroups.join(', ')}</strong>. Ular o&apos;z joyida qoladi.
          Davom etish uchun &laquo;Tasdiqlash&raquo; ni bosing.
        </div>
      )}
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3">
        <Button variant="secondary" onClick={onClose}>
          Bekor qilish
        </Button>
        <Button type="submit" loading={saving} disabled={!branchId}>
          {confirmGroups ? 'Tasdiqlash' : "Ko'chirish"}
        </Button>
      </div>
    </form>
  );
}
