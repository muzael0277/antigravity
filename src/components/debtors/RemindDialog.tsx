'use client';

import { useState } from 'react';
import { Send } from 'lucide-react';
import { sendJson } from '@/lib/fetch-json';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Field, inputClass } from '@/components/ui/Field';
import { DEFAULT_COOLDOWN_DAYS, MAX_COOLDOWN_DAYS } from '@/lib/debt-aging';

interface Summary {
  debtors: number;
  messages: number;
  sms: number;
  telegram: number;
  skippedCooldown: number;
  skippedNoContact: number;
  skippedNoDebt: number;
  duplicates: number;
  reminded: number;
  smsMode?: string;
  error?: string;
}

/**
 * Tanlangan qarzdorlarga ommaviy eslatma: avval hisob-kitob (hech narsa yuborilmaydi),
 * keyin tasdiqlash. Yaqinda eslatma olganlar va takroriylar avtomatik o'tkazib yuboriladi.
 */
export default function RemindDialog({
  studentIds,
  onClose,
  onDone,
}: {
  /** null — oyna yopiq */
  studentIds: string[] | null;
  onClose: () => void;
  onDone: (sent: Summary) => void;
}) {
  const [sms, setSms] = useState(true);
  const [telegram, setTelegram] = useState(false);
  const [toStudents, setToStudents] = useState(true);
  const [toParents, setToParents] = useState(false);
  const [cooldown, setCooldown] = useState(String(DEFAULT_COOLDOWN_DAYS));
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<Summary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const payload = () => ({
    studentIds,
    sms,
    telegram,
    toStudents,
    toParents,
    cooldownDays: Number(cooldown),
    text: text.trim() || undefined,
  });

  /** Sozlama o'zgarsa, eski hisob-kitob eskirgan hisoblanadi */
  const touch = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPreview(null);
    setError('');
  };

  async function calculate() {
    setBusy(true);
    setError('');
    const res = await sendJson<Summary>('/api/finance/debtors/remind', 'POST', { ...payload(), dryRun: true });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setPreview(res.data);
  }

  async function send() {
    if (!preview) return;
    setBusy(true);
    setError('');
    const res = await sendJson<Summary>('/api/finance/debtors/remind', 'POST', {
      ...payload(),
      confirm: true,
      expectedCount: preview.messages,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      if (res.data && typeof res.data.messages === 'number') setPreview(res.data);
      return;
    }
    setPreview(null);
    onDone(res.data);
  }

  function close() {
    setPreview(null);
    setError('');
    onClose();
  }

  return (
    <Modal open={!!studentIds} title={`Qarz eslatmasi (${studentIds?.length ?? 0} ta tanlangan)`} onClose={close} size="md">
      <div className="space-y-4">
        <fieldset className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <legend className="text-xs font-medium text-fg-2 mb-1">Kanal</legend>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={sms} onChange={(e) => touch(setSms)(e.target.checked)} /> SMS
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={telegram} onChange={(e) => touch(setTelegram)(e.target.checked)} /> Telegram
          </label>
        </fieldset>
        <fieldset className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <legend className="text-xs font-medium text-fg-2 mb-1">Kimga</legend>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={toStudents} onChange={(e) => touch(setToStudents)(e.target.checked)} /> O&apos;quvchiga
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={toParents} onChange={(e) => touch(setToParents)(e.target.checked)} /> Ota-onaga
          </label>
        </fieldset>
        <Field
          label="Takror eslatmasiz muddat (kun)"
          hint={`Shu kun ichida eslatma olgan qarzdorga qayta yuborilmaydi (0–${MAX_COOLDOWN_DAYS}).`}
        >
          {(id, d) => (
            <input
              id={id}
              aria-describedby={d}
              type="number"
              min={0}
              max={MAX_COOLDOWN_DAYS}
              value={cooldown}
              onChange={(e) => touch(setCooldown)(e.target.value)}
              className={inputClass}
            />
          )}
        </Field>
        <Field label="Matn (ixtiyoriy)" hint="Bo'sh qoldirilsa, markazning standart qarz matni ishlatiladi. {student}, {debt}, {school} ishlatish mumkin.">
          {(id, d) => (
            <textarea
              id={id}
              aria-describedby={d}
              rows={3}
              maxLength={1000}
              value={text}
              onChange={(e) => touch(setText)(e.target.value)}
              className={inputClass}
            />
          )}
        </Field>

        {preview && (
          <div className="rounded-xl border border-border bg-surface-2 px-3.5 py-3 text-sm space-y-1" data-testid="remind-preview">
            <p>
              Qarzdorlar: <b>{preview.debtors}</b> · yuboriladigan xabarlar: <b>{preview.messages}</b> (SMS {preview.sms}, Telegram{' '}
              {preview.telegram})
            </p>
            {preview.skippedCooldown > 0 && <p className="text-muted">Yaqinda eslatma olgan, o&apos;tkazildi: {preview.skippedCooldown}</p>}
            {preview.skippedNoContact > 0 && <p className="text-muted">Bog&apos;lanish ma&apos;lumoti yo&apos;q: {preview.skippedNoContact}</p>}
            {preview.skippedNoDebt > 0 && <p className="text-muted">Qarzi yo&apos;q: {preview.skippedNoDebt}</p>}
            {preview.duplicates > 0 && <p className="text-muted">Bugun allaqachon yuborilgan: {preview.duplicates}</p>}
            {preview.smsMode === 'DRY_RUN' && <p className="text-warning-ink">SMS sinov rejimida: haqiqiy SMS ketmaydi.</p>}
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger-ink">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={close}>
            Bekor qilish
          </Button>
          {preview && preview.messages > 0 ? (
            <Button icon={<Send className="w-4 h-4" />} loading={busy} onClick={send}>
              Yuborish ({preview.messages})
            </Button>
          ) : (
            <Button loading={busy} onClick={calculate}>
              Hisoblash
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
