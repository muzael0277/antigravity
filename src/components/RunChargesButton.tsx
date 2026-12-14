'use client';

import { useState } from 'react';
import { Calculator, Loader2 } from 'lucide-react';
import { sendJson } from '@/lib/fetch-json';

/**
 * "Muddati kelganlarni hisoblash": cron bilan bir xil mantiq, faqat joriy markaz uchun.
 * Qayta bosilsa ham ikki marta hisoblamaydi.
 */
export default function RunChargesButton({ onDone }: { onDone?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function run() {
    setBusy(true);
    setMessage('');
    const { ok, data, error } = await sendJson<{ created: number; enrollments: number }>(
      '/api/finance/charges',
      'POST'
    );
    setBusy(false);
    if (!ok) {
      setMessage(error);
      return;
    }
    setMessage(
      data.created > 0
        ? `${data.created} ta yangi hisob yozildi (${data.enrollments} ta a'zolik tekshirildi)`
        : `Yangi hisob yo'q: hammasi allaqachon hisoblangan (${data.enrollments} ta a'zolik)`
    );
    onDone?.();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={run}
        disabled={busy}
        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Calculator className="w-4 h-4" />}
        Muddati kelganlarni hisoblash
      </button>
      {message && <p className="text-xs text-slate-500 max-w-xs text-right">{message}</p>}
    </div>
  );
}
