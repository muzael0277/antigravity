'use client';

import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import Modal from './Modal';
import Button from './Button';

/** O'chirish kabi qaytarib bo'lmaydigan amallar uchun tasdiqlash oynasi */
export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "O'chirish",
  danger = true,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  onClose: () => void;
  /** Xato matni qaytarilsa, oyna ochiq qoladi */
  onConfirm: () => Promise<string | void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function close() {
    setError('');
    onClose();
  }

  async function confirm() {
    setBusy(true);
    setError('');
    const err = await onConfirm();
    setBusy(false);
    if (err) setError(err);
    else close();
  }

  return (
    <Modal open={open} title={title} onClose={close} size="sm">
      <div className="space-y-4">
        <div className="flex gap-3">
          <div
            className={`shrink-0 w-10 h-10 rounded-full flex items-center justify-center ${
              danger ? 'bg-danger-soft text-danger-ink' : 'bg-warning-soft text-warning-ink'
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="text-sm text-fg-2 leading-relaxed pt-1">{message}</div>
        </div>
        {error && (
          <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
            {error}
          </div>
        )}
        <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3">
          <Button type="button" variant="secondary" data-autofocus onClick={close}>
            Bekor qilish
          </Button>
          <Button
            type="button"
            variant={danger ? 'danger' : 'primary'}
            loading={busy}
            onClick={confirm}
            className="px-5"
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
