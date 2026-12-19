'use client';

import { useState } from 'react';
import { Calculator, Loader2 } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import { CHARGE_KIND_LABELS } from '@/lib/billing';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Table, THead, TH, TD, tbodyClass, trClass } from '@/components/ui/Table';
import { fmtDate, fmtMoney } from '@/components/student/parts';

interface PreviewRow {
  studentId: string;
  groupId: string;
  studentName: string;
  studentCode: string | null;
  groupName: string;
  kind: string;
  period: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  amount: number;
  dueDate: string | null;
}

interface Preview {
  count: number;
  total: number;
  enrollments: number;
  failed: number;
  graceDays: number;
  byKind: { kind: string; count: number; total: number }[];
  rows: PreviewRow[];
  truncated: boolean;
}

function periodText(r: PreviewRow): string {
  if (r.periodStart && r.periodEnd) return `${fmtDate(r.periodStart)} — ${fmtDate(r.periodEnd)}`;
  return r.period ?? '—';
}

/**
 * "Muddati kelganlarni hisoblash": avval OLDINDAN KO'RISH (hech narsa yozilmaydi), tasdiqlansa — haqiqiy hisoblash.
 * Ko'rsatilgan ro'yxat va yoziladigan hisoblar bitta kod yo'lidan chiqadi; qayta bosilsa ikki marta hisoblamaydi.
 */
export default function RunChargesButton({ onDone }: { onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadError, setLoadError] = useState('');
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState('');
  const [message, setMessage] = useState('');

  async function openPreview() {
    setOpen(true);
    setLoading(true);
    setPreview(null);
    setLoadError('');
    setRunError('');
    setMessage('');
    const { ok, data } = await fetchJson<Preview & { error?: string }>('/api/finance/charges/preview');
    setLoading(false);
    if (!ok) {
      setLoadError(data.error || "Oldindan ko'rishni yuklab bo'lmadi");
      return;
    }
    setPreview(data);
  }

  async function confirm() {
    setRunning(true);
    setRunError('');
    const { ok, data, error } = await sendJson<{ created: number; enrollments: number; failed?: number }>(
      '/api/finance/charges',
      'POST'
    );
    setRunning(false);
    if (!ok) {
      setRunError(error);
      return;
    }
    const failedNote = data.failed ? ` Xato: ${data.failed} ta (Fon ishlari sahifasida qayta urinib ko'ring).` : '';
    setMessage(
      data.created > 0
        ? `${data.created} ta yangi hisob yozildi (${data.enrollments} ta a'zolik tekshirildi).${failedNote}`
        : `Yangi hisob yo'q: hammasi allaqachon hisoblangan (${data.enrollments} ta a'zolik).${failedNote}`
    );
    setOpen(false);
    onDone?.();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={openPreview}
        className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
      >
        <Calculator className="w-4 h-4" />
        Muddati kelganlarni hisoblash
      </button>
      {message && <p className="text-xs text-muted max-w-xs text-right">{message}</p>}

      <Modal open={open} title="Hisoblashni oldindan ko'rish" onClose={() => !running && setOpen(false)} size="lg">
        <div className="p-5 space-y-4">
          {loading && (
            <p className="flex items-center gap-2 text-sm text-muted">
              <Loader2 className="w-4 h-4 animate-spin" /> Hisoblanadigan summalar tayyorlanmoqda…
            </p>
          )}
          {loadError && (
            <p role="alert" className="text-sm text-danger-ink">
              {loadError}
            </p>
          )}
          {preview && preview.count === 0 && (
            <p className="text-sm text-fg-2">
              Hozir hisoblanadigan yangi hisob yo&apos;q: hammasi allaqachon hisoblangan ({preview.enrollments} ta
              a&apos;zolik tekshirildi).
            </p>
          )}
          {preview && preview.count > 0 && (
            <>
              <p className="text-sm text-fg-2">
                <b className="text-fg">{preview.count} ta</b> hisob, jami{' '}
                <b className="text-fg">{fmtMoney(preview.total)} so&apos;m</b>. Hozircha hech narsa yozilmagan:
                tasdiqlasangiz, aynan shu hisoblar yoziladi.
              </p>
              <ul className="flex flex-wrap gap-2 text-xs">
                {preview.byKind.map((k) => (
                  <li key={k.kind} className="px-2.5 py-1 rounded-full bg-surface-3 text-fg-2 border border-border">
                    {CHARGE_KIND_LABELS[k.kind] ?? k.kind}: {k.count} ta • {fmtMoney(k.total)} so&apos;m
                  </li>
                ))}
              </ul>
              <div className="max-h-[50vh] overflow-y-auto rounded-xl">
                <Table minWidth={620} caption="Yoziladigan hisoblar">
                  <THead>
                    <tr>
                      <TH>O&apos;quvchi</TH>
                      <TH>Guruh</TH>
                      <TH>Davr</TH>
                      <TH className="text-right">Summa</TH>
                      <TH>Muddati</TH>
                    </tr>
                  </THead>
                  <tbody className={tbodyClass}>
                    {preview.rows.map((r, i) => (
                      <tr key={`${r.studentId}-${r.groupId}-${r.periodStart ?? r.period}-${i}`} className={trClass}>
                        <TD>
                          <p className="font-medium text-fg">{r.studentName}</p>
                          {r.studentCode && <p className="text-xs text-muted">{r.studentCode}</p>}
                        </TD>
                        <TD>
                          {r.groupName}
                          <p className="text-xs text-muted">{CHARGE_KIND_LABELS[r.kind] ?? r.kind}</p>
                        </TD>
                        <TD className="whitespace-nowrap">{periodText(r)}</TD>
                        <TD className="text-right font-semibold whitespace-nowrap">{fmtMoney(r.amount)}</TD>
                        <TD className="whitespace-nowrap">{fmtDate(r.dueDate)}</TD>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
              {preview.truncated && (
                <p className="text-xs text-muted">
                  Ro&apos;yxatda dastlabki {preview.rows.length} ta ko&apos;rsatildi; jami son va summa to&apos;liq hisoblangan.
                </p>
              )}
            </>
          )}
          {preview && preview.failed > 0 && (
            <p role="status" className="text-xs font-medium text-warning-ink">
              {preview.failed} ta a&apos;zolikni tekshirib bo&apos;lmadi: ular ro&apos;yxatga kirmagan. Hisoblashdan keyin
              Fon ishlari sahifasida xato tafsilotini ko&apos;ring.
            </p>
          )}
          {runError && (
            <p role="alert" className="text-sm text-danger-ink">
              {runError}
            </p>
          )}
          <div className="flex justify-end gap-3 pt-1">
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={running}>
              Yopish
            </Button>
            {preview && preview.count > 0 && (
              <Button onClick={confirm} loading={running}>
                {preview.count} ta hisobni yozish
              </Button>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
