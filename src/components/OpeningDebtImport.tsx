'use client';

import { useRef, useState } from 'react';
import { Download, FileUp, Loader2 } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import type { OpeningPreview } from '@/lib/opening-debt';

const fmt = (n: number) => n.toLocaleString('ru-RU');
const ymdToRu = (s: string | null) => (s ? s.split('-').reverse().join('.') : '—');

/**
 * "Eski qarzlarni yuklash": shablonni yuklab olish, Excel/CSV faylni tekshirish (saqlamasdan),
 * natijani ko'rib chiqish va faqat xatosiz qatorlarni saqlash.
 */
export default function OpeningDebtImport({ onDone }: { onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<OpeningPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  function reset() {
    setFile(null);
    setPreview(null);
    setError('');
    if (inputRef.current) inputRef.current.value = '';
  }

  async function send(mode: 'preview' | 'save') {
    if (!file) return;
    setBusy(true);
    setError('');
    const fd = new FormData();
    fd.append('file', file);
    fd.append('mode', mode);
    if (mode === 'save' && preview) fd.append('expected', String(preview.validCount));
    try {
      const res = await fetch('/api/finance/opening-debts', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Xatolik yuz berdi');
        if (res.status === 409) setPreview(null);
        return;
      }
      if (mode === 'preview') {
        setPreview(data as OpeningPreview);
      } else {
        setResult(
          `${data.created} ta o'quvchiga eski qarz yozildi, jami ${fmt(data.total)} so'm.` +
            (data.errorCount ? ` ${data.errorCount} ta xato qator saqlanmadi.` : '')
        );
        reset();
        setOpen(false);
        onDone?.();
      }
    } catch {
      setError("Server bilan bog'lanib bo'lmadi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={() => {
          setResult('');
          setOpen(true);
        }}
        className="px-4 py-2 rounded-xl border border-border bg-surface hover:bg-surface-2 text-fg-2 text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
      >
        <FileUp className="w-4 h-4" />
        Eski qarzlarni yuklash
      </button>
      {result && <p className="text-xs text-success-ink max-w-xs text-right">{result}</p>}

      <Modal
        open={open}
        title="Eski qarzlarni Excel'dan yuklash"
        size="lg"
        onClose={() => {
          if (!busy) {
            setOpen(false);
            reset();
          }
        }}
      >
        <div className="space-y-4 text-sm">
          <p className="text-muted">
            EXXO CRM&apos;ga o&apos;tishdan oldingi qarzlarni kiriting. Har bir qatorda o&apos;quvchining telefoni (yoki
            to&apos;liq ism-familiyasi), qarz summasi, ixtiyoriy sana va izoh bo&apos;ladi. O&apos;quvchilar avval
            EXXO CRM&apos;da bo&apos;lishi kerak. Eski qarz o&apos;quvchi balansiga &quot;Eski qarz&quot; deb yoziladi va
            to&apos;lovlar uni oddiy qarz kabi yopadi.
          </p>
          <a
            href="/api/finance/opening-debts"
            className="inline-flex items-center gap-1.5 text-primary-ink font-semibold hover:underline"
          >
            <Download className="w-4 h-4" />
            Shablonni yuklab olish (.xlsx)
          </a>

          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              aria-label="Excel yoki CSV fayl"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setPreview(null);
                setError('');
              }}
              className="flex-1 min-w-0 text-sm text-fg-2 cursor-pointer file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border file:border-border file:bg-surface-3 file:text-fg file:font-semibold file:cursor-pointer file:transition hover:file:bg-surface-4 focus-visible:outline-none focus-visible:file:ring-2 focus-visible:file:ring-primary"
            />
            <button
              type="button"
              disabled={!file || busy}
              onClick={() => send('preview')}
              className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer transition"
            >
              {busy && !preview ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              Tekshirish
            </button>
          </div>

          {error && (
            <p role="alert" className="text-danger-ink font-medium">
              {error}
            </p>
          )}

          {preview && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2 text-xs font-semibold">
                <span className="px-2.5 py-1 rounded-full bg-success-soft text-success-ink">
                  Saqlanadi: {preview.validCount} ta, jami {fmt(preview.validTotal)} so&apos;m
                </span>
                {preview.errorCount > 0 && (
                  <span className="px-2.5 py-1 rounded-full bg-danger-soft text-danger-ink">
                    Xato: {preview.errorCount} ta (saqlanmaydi)
                  </span>
                )}
              </div>
              <div className="max-h-80 overflow-auto border border-border rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-surface-2 sticky top-0 text-muted uppercase tracking-wide">
                    <tr>
                      <th scope="col" className="px-3 py-2">Qator</th>
                      <th scope="col" className="px-3 py-2">O&apos;quvchi</th>
                      <th scope="col" className="px-3 py-2">Summa</th>
                      <th scope="col" className="px-3 py-2">Sana</th>
                      <th scope="col" className="px-3 py-2">Natija</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {preview.rows.map((r) => (
                      <tr key={r.line} className={r.error ? 'bg-danger-soft' : ''}>
                        <td className="px-3 py-2 text-muted">{r.line}</td>
                        <td className="px-3 py-2">
                          <span className="font-medium text-fg">{r.studentName || r.name || '—'}</span>
                          {r.phone && <span className="block text-muted">{r.phone}</span>}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{r.amount ? `${fmt(r.amount)} so'm` : '—'}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{ymdToRu(r.date)}</td>
                        <td className="px-3 py-2">
                          {r.error ? (
                            <span className="text-danger-ink font-medium">{r.error}</span>
                          ) : (
                            <span className="text-success-ink font-medium">To&apos;g&apos;ri</span>
                          )}
                          {r.warning && <span className="block text-warning-ink">{r.warning}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={reset}
                  className="px-4 py-2 rounded-xl border border-border bg-surface hover:bg-surface-2 text-fg-2 text-sm font-semibold cursor-pointer"
                >
                  Boshqa fayl
                </button>
                <button
                  type="button"
                  disabled={busy || preview.validCount === 0}
                  onClick={() => send('save')}
                  className="px-4 py-2 rounded-xl bg-danger hover:bg-danger-hover disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  {preview.validCount} ta qarzni saqlash
                </button>
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
