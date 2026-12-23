'use client';

import { useEffect, useState } from 'react';
import { Loader2, Printer, Search } from 'lucide-react';
import { TableEmpty } from '@/components/ui/Table';
import { formatReceiptNumber, formatTashkentDateTime } from '@/lib/receipt-core';
import { getAutoReceipt, printReceiptById, setAutoReceipt } from '@/lib/receipt-print';
import { Badge } from '@/components/ui/Badge';

interface ReceiptRow {
  id: string;
  number: number;
  /** To'lov cheki yoki qaytarish cheki */
  kind: 'PAYMENT' | 'REFUND';
  studentName: string;
  amount: number;
  method: string;
  /** Ko'rinadigan usul(lar): bo'lingan to'lovda "Naqd + Uzum", maxsus nom bilan */
  methods: string;
  forMonth: string;
  paidAt: string;
  cashierName: string | null;
  printCount: number;
  refundedAmount: number;
  paymentDeleted: boolean;
  /** To'lov bekor qilingan: chekda "BEKOR QILINGAN" belgisi bor */
  voided: boolean;
}

export default function ReceiptsPanel() {
  const [rows, setRows] = useState<ReceiptRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [auto, setAuto] = useState(getAutoReceipt);
  const [showHelp, setShowHelp] = useState(false);

  async function load(query: string) {
    setLoading(true);
    const res = await fetch(`/api/receipts?q=${encodeURIComponent(query)}`);
    const data = await res.json().catch(() => ({}));
    setRows(res.ok ? data.receipts || [] : []);
    setLoading(false);
  }

  useEffect(() => {
    const t = setTimeout(() => load(q), 300);
    return () => clearTimeout(t);
  }, [q]);

  async function reprint(id: string) {
    setBusy(id);
    setError(await printReceiptById(id));
    setBusy(null);
    await load(q);
  }

  return (
    <div>
      <div className="p-4 border-b border-border-subtle flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <label className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Chek raqami yoki o'quvchi ismi"
            aria-label="Cheklarni qidirish"
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-border text-sm bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
        </label>
        <div className="flex items-center gap-4 text-sm">
          <label className="flex items-center gap-2 text-fg-2 cursor-pointer">
            <input
              type="checkbox"
              suppressHydrationWarning
              checked={auto}
              onChange={(e) => {
                setAuto(e.target.checked);
                setAutoReceipt(e.target.checked);
              }}
            />
            To&apos;lovdan keyin chek avtomatik chiqsin (shu kompyuterda)
          </label>
          <button
            type="button"
            onClick={() => setShowHelp((v) => !v)}
            className="text-primary-ink font-semibold hover:underline cursor-pointer"
          >
            Printerni sozlash
          </button>
        </div>
      </div>

      {showHelp && (
        <div className="p-4 border-b border-border-subtle bg-surface-2 text-sm text-fg-2 space-y-2">
          <p className="font-semibold text-fg">Xprinter (80 mm) bilan chekni oynasiz chiqarish</p>
          <ol className="list-decimal pl-5 space-y-1">
            <li>Windows&apos;da Xprinter drayverini o&apos;rnating va uni asosiy printer (Default) qilib belgilang. Qog&apos;oz o&apos;lchami: 80 mm.</li>
            <li>Ish stolidagi Chrome yorlig&apos;ini nusxalab, Xususiyatlar → Obyekt qatori oxiriga bo&apos;sh joy bilan <code>--kiosk-printing</code> qo&apos;shing.</li>
            <li>Barcha Chrome oynalarini yopib, CRM&apos;ni shu yorliq orqali oching.</li>
          </ol>
          <p>Shundan keyin to&apos;lov saqlanishi bilan chek o&apos;zi chiqadi. Bu sozlamasiz ham ishlaydi, faqat har safar chop etish oynasida Enter bosish kerak bo&apos;ladi.</p>
        </div>
      )}

      {error && <p className="px-5 py-2 text-sm text-danger-ink">{error}</p>}

      <div className="relative overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface-2 border-b border-border text-xs font-semibold text-muted uppercase tracking-wide">
            <tr>
              <th scope="col" className="px-5 py-3 font-semibold">№</th>
              <th scope="col" className="px-5 py-3 font-semibold">O&apos;quvchi</th>
              <th scope="col" className="px-5 py-3 font-semibold">Summa</th>
              <th scope="col" className="px-5 py-3 font-semibold hidden md:table-cell">Vaqt</th>
              <th scope="col" className="px-5 py-3 font-semibold hidden lg:table-cell">Kassir</th>
              <th scope="col" className="px-3 py-3">
                <span className="sr-only">Chop etish</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-5 py-6 text-center text-muted">
                  <Loader2 className="w-4 h-4 animate-spin inline" />
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <TableEmpty colSpan={6} title="Cheklar hali yo'q" />
            ) : (
              rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-3 font-mono text-fg">{formatReceiptNumber(r.number)}</td>
                  <td className="px-5 py-3 text-fg">
                    {r.studentName}
                    {r.kind === 'REFUND' && (
                      <span className="block mt-0.5">
                        <Badge tone="danger">Qaytarish cheki</Badge>
                      </span>
                    )}
                    {r.voided && (
                      <span className="block mt-0.5">
                        <Badge tone="neutral">Bekor qilingan</Badge>
                      </span>
                    )}
                    {r.paymentDeleted && (
                      <span className="block text-[11px] font-semibold text-danger-ink">to&apos;lov o&apos;chirilgan</span>
                    )}
                  </td>
                  <td className="px-5 py-3 font-semibold text-fg whitespace-nowrap">
                    <span className={r.kind === 'REFUND' ? 'text-danger-ink' : r.voided ? 'text-muted line-through' : ''}>
                      {r.kind === 'REFUND' ? '−' : ''}
                      {r.amount.toLocaleString('ru-RU')} so&apos;m
                    </span>
                    <span className="block text-[11px] font-medium text-muted">
                      {r.methods} · {r.forMonth}
                    </span>
                    {r.kind !== 'REFUND' && r.refundedAmount > 0 && (
                      <span className="block text-[11px] font-semibold text-danger-ink">
                        qaytarilgan: -{r.refundedAmount.toLocaleString('ru-RU')}
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-3 text-muted hidden md:table-cell whitespace-nowrap">
                    {formatTashkentDateTime(r.paidAt)}
                  </td>
                  <td className="px-5 py-3 text-muted hidden lg:table-cell">{r.cashierName || '—'}</td>
                  <td className="px-3 py-1.5 text-right">
                    <button
                      type="button"
                      onClick={() => reprint(r.id)}
                      disabled={busy === r.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-xs font-semibold text-fg-2 hover:bg-surface-2 cursor-pointer"
                      title={r.printCount > 0 ? `${r.printCount} marta chop etilgan` : 'Hali chop etilmagan'}
                    >
                      {busy === r.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
                      {r.printCount > 0 ? 'Qayta' : 'Chop etish'}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
