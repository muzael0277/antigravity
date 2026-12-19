'use client';

import { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import MoneyInput from '@/components/ui/MoneyInput';
import { Field, Input, Select, Textarea, inputClass } from '@/components/ui/Field';
import { sendJson } from '@/lib/fetch-json';
import { formatMoney } from '@/lib/money-input';
import {
  CUSTOM_LABEL_MAX,
  DEFAULT_METHOD,
  METHOD_LABELS,
  PAYMENT_METHODS,
  creditsTuition,
  isPaymentMethod,
  methodDisplay,
  type PaymentMethodKey,
} from '@/lib/payment-methods';
import { checkRefund, cleanReason, refundRemaining } from '@/lib/payment-rules';
import { getAutoReceipt, printReceipt, type PrintableReceipt } from '@/lib/receipt-print';

/** Qaytarish yoki bekor qilish uchun tanlangan to'lov */
export interface PaymentActionTarget {
  id: string;
  studentId: string;
  studentName: string;
  amount: number;
  refundedAmount: number;
  method: string;
  methodLabel?: string | null;
  purpose?: string | null;
  /** Bo'lingan to'lovning bir qatori: bekor qilish butun to'lovga (hamma qatorga) tegadi */
  split?: boolean;
}

function newKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function ErrorBanner({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm"
    >
      <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />
      <span>{children}</span>
    </div>
  );
}

interface CommonProps {
  /** To'lov saqlangach: ro'yxat/balansni yangilash */
  onDone: () => void | Promise<void>;
  onClose: () => void;
}

// ---------------------------------------------------------------------------
// Qaytarish
// ---------------------------------------------------------------------------

interface RefundSaveResponse {
  receipt?: PrintableReceipt | null;
}

function RefundForm({
  payment,
  onDone,
  onClose,
  onReceiptError,
}: CommonProps & { payment: PaymentActionTarget; onReceiptError?: (message: string) => void }) {
  const remaining = refundRemaining(payment);
  const [amount, setAmount] = useState(String(remaining));
  const [method, setMethod] = useState<PaymentMethodKey>(isPaymentMethod(payment.method) ? payment.method : DEFAULT_METHOD);
  const [methodLabel, setMethodLabel] = useState(payment.methodLabel ?? '');
  const [reason, setReason] = useState('');
  const [idempotencyKey] = useState(newKey);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError('');
    // Server bilan bir xil qoidalar va xato matnlari (src/lib/payment-rules.ts)
    const check = checkRefund(payment, Number(amount) || 0);
    if (!check.ok) return setError(check.error);
    if (!cleanReason(reason)) return setError('Qaytarish sababini yozing (kamida 3 belgi)');
    if (method === 'OTHER' && !methodLabel.trim()) return setError('"Boshqa" usul uchun nomini yozing');

    setSaving(true);
    const { ok, data, error: serverError } = await sendJson<RefundSaveResponse>(
      `/api/students/${encodeURIComponent(payment.studentId)}/billing`,
      'POST',
      {
        action: 'refundPayment',
        paymentId: payment.id,
        amount: check.amount,
        reason: reason.trim(),
        method,
        methodLabel: method === 'OTHER' ? methodLabel.trim() : undefined,
        idempotencyKey,
      }
    );
    setSaving(false);
    if (!ok) return setError(serverError);

    onClose();
    void onDone();
    // Qaytarish cheki alohida chop etiladi (asl to'lov cheki o'zgarmaydi)
    if (data.receipt && getAutoReceipt()) {
      printReceipt(data.receipt).catch(() =>
        onReceiptError?.("Qaytarish chekini chiqarib bo'lmadi, Cheklar bo'limidan qayta chop eting")
      );
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div className="rounded-xl border border-border bg-surface-2 p-3.5 text-sm space-y-1">
        <p className="font-semibold text-fg">{payment.studentName}</p>
        <p className="text-fg-2">
          To&apos;lov: <b className="text-fg">{formatMoney(payment.amount)} so&apos;m</b> (
          {methodDisplay(payment.method, payment.methodLabel)})
        </p>
        {payment.refundedAmount > 0 && (
          <p className="text-danger-ink">Avval qaytarilgan: {formatMoney(payment.refundedAmount)} so&apos;m</p>
        )}
        <p className="text-fg-2">
          Qaytarish mumkin: <b className="text-fg">{formatMoney(remaining)} so&apos;m</b>
        </p>
      </div>

      <Field
        label="Qaytariladigan summa (so'm)"
        required
        hint={
          creditsTuition(payment.purpose)
            ? "Qaytarilgan summa o'quvchi balansidan ayiriladi. To'lov yozuvi o'chirilmaydi."
            : "Bu to'lov o'qish balansiga kirmagan: faqat kassadan chiqim bo'ladi. To'lov yozuvi o'chirilmaydi."
        }
      >
        {(id, describedBy) => (
          <div className="flex gap-2">
            <MoneyInput
              id={id}
              aria-describedby={describedBy}
              className={inputClass}
              value={amount}
              onChange={setAmount}
            />
            <Button variant="secondary" onClick={() => setAmount(String(remaining))} className="shrink-0">
              To&apos;liq
            </Button>
          </div>
        )}
      </Field>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Qaytarish usuli">
          {(id) => (
            <Select id={id} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethodKey)}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {METHOD_LABELS[m]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {method === 'OTHER' && (
          <Field label="Usul nomi" required>
            {(id) => (
              <Input
                id={id}
                value={methodLabel}
                maxLength={CUSTOM_LABEL_MAX}
                placeholder="Masalan: Apelsin"
                onChange={(e) => setMethodLabel(e.target.value)}
              />
            )}
          </Field>
        )}
      </div>

      <Field label="Sabab" required hint="Sabab qaytarish chekida va tarixda ko'rinadi">
        {(id, describedBy) => (
          <Textarea
            id={id}
            aria-describedby={describedBy}
            value={reason}
            maxLength={300}
            placeholder="Masalan: o'quvchi guruhdan chiqdi"
            onChange={(e) => setReason(e.target.value)}
          />
        )}
      </Field>

      {error && <ErrorBanner>{error}</ErrorBanner>}

      <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3">
        <Button variant="secondary" onClick={onClose}>
          Bekor qilish
        </Button>
        <Button type="submit" variant="danger" loading={saving} className="px-5">
          Qaytarish
        </Button>
      </div>
    </form>
  );
}

/**
 * To'lovni to'liq yoki qisman qaytarish. Qaytarish yangi yozuv va alohida chek bilan saqlanadi:
 * asl to'lov o'zgarmaydi va o'chirilmaydi. Sabab majburiy.
 */
export function RefundPaymentModal({
  payment,
  onClose,
  onDone,
  onReceiptError,
}: CommonProps & {
  payment: PaymentActionTarget | null;
  onReceiptError?: (message: string) => void;
}) {
  return (
    <Modal open={!!payment} title="To'lovni qaytarish" onClose={onClose}>
      {payment && (
        <RefundForm
          key={payment.id}
          payment={payment}
          onClose={onClose}
          onDone={onDone}
          onReceiptError={onReceiptError}
        />
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Bekor qilish
// ---------------------------------------------------------------------------

function VoidForm({ payment, onDone, onClose }: CommonProps & { payment: PaymentActionTarget }) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError('');
    if (!cleanReason(reason)) return setError('Bekor qilish sababini yozing (kamida 3 belgi)');
    setSaving(true);
    const { ok, error: serverError } = await sendJson('/api/finance', 'POST', {
      type: 'voidPayment',
      id: payment.id,
      reason: reason.trim(),
    });
    setSaving(false);
    if (!ok) return setError(serverError);
    onClose();
    void onDone();
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div className="text-sm text-fg-2 leading-relaxed space-y-2">
        <p>
          <b className="text-fg">{payment.studentName}</b> uchun{' '}
          <b className="text-fg">{formatMoney(payment.amount)} so&apos;m</b> to&apos;lov bekor qilinadi.
        </p>
        <p>
          Yozuv va cheki tarixda saqlanadi, lekin kirim va o&apos;quvchi balansidan chiqariladi.
          {payment.split && " Bu bo'lingan to'lov: uning hamma qatorlari birga bekor qilinadi."}
        </p>
        <p className="text-muted">
          Pul o&apos;quvchiga qaytarilgan bo&apos;lsa, bekor qilish emas, &quot;Qaytarish&quot;dan foydalaning.
        </p>
      </div>

      <Field label="Bekor qilish sababi" required>
        {(id) => (
          <Textarea
            id={id}
            value={reason}
            maxLength={300}
            placeholder="Masalan: noto'g'ri o'quvchiga kiritilgan"
            onChange={(e) => setReason(e.target.value)}
          />
        )}
      </Field>

      {error && <ErrorBanner>{error}</ErrorBanner>}

      <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3">
        <Button variant="secondary" onClick={onClose}>
          Yopish
        </Button>
        <Button type="submit" variant="danger" loading={saving} className="px-5">
          To&apos;lovni bekor qilish
        </Button>
      </div>
    </form>
  );
}

/** To'lovni sabab bilan bekor qilish (o'chirish o'rniga): yozuv saqlanadi, kirim va balansga kirmaydi */
export function VoidPaymentModal({
  payment,
  onClose,
  onDone,
}: CommonProps & { payment: PaymentActionTarget | null }) {
  return (
    <Modal open={!!payment} title="To'lovni bekor qilish" onClose={onClose}>
      {payment && <VoidForm key={payment.id} payment={payment} onClose={onClose} onDone={onDone} />}
    </Modal>
  );
}
