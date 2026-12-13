'use client';

import { useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import Modal from './Modal';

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
              danger ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-600'
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="text-sm text-slate-600 leading-relaxed pt-1">{message}</div>
        </div>
        {error && (
          <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
            {error}
          </div>
        )}
        <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3">
          <button
            type="button"
            data-autofocus
            onClick={close}
            className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            Bekor qilish
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={confirm}
            className={`px-5 py-2.5 rounded-xl text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer ${
              danger ? 'bg-red-600 hover:bg-red-700' : 'bg-amber-600 hover:bg-amber-700'
            }`}
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
