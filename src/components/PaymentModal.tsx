'use client';

import { useEffect, useId, useState } from 'react';
import { AlertCircle, Plus, Search, Trash2 } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import MoneyInput from '@/components/ui/MoneyInput';
import { Field, Input, Select, inputClass } from '@/components/ui/Field';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import { formatMoney } from '@/lib/money-input';
import {
  CUSTOM_LABEL_MAX,
  DEFAULT_METHOD,
  DEFAULT_PURPOSE,
  METHOD_LABELS,
  PAYMENT_METHODS,
  PAYMENT_PURPOSES,
  PURPOSE_LABELS,
  creditsTuition,
  type PaymentMethodKey,
  type PaymentPurposeKey,
} from '@/lib/payment-methods';
import { MAX_SPLIT_LINES, discountReasonFor, normalizeLines } from '@/lib/payment-rules';
import { getAutoReceipt, printReceipt, type PrintableReceipt } from '@/lib/receipt-print';

/** To'lov oynasida tanlanadigan o'quvchi (`GET /api/finance/students` natijasi bilan bir xil) */
export interface PaymentStudent {
  id: string;
  fullName: string;
  phone: string | null;
  studentCode: string | null;
  isActive?: boolean;
  /** Manfiy = qarz */
  balance: number;
  groups: { id: string; name: string }[];
}

interface LineState {
  key: number;
  /** Faqat raqamlar ("260000") */
  amount: string;
  method: PaymentMethodKey;
  methodLabel: string;
  purpose: PaymentPurposeKey;
  groupId: string;
}

interface SaveResponse {
  receipt?: PrintableReceipt | null;
  duplicateWarning?: boolean;
}

const newLine = (key: number): LineState => ({
  key,
  amount: '',
  method: DEFAULT_METHOD,
  methodLabel: '',
  purpose: DEFAULT_PURPOSE,
  groupId: '',
});

/**
 * Bu oyna ochilganda bir marta yaratiladigan tasodifiy kalit: bir xil so'rov takror yuborilsa
 * (ikki marta bosish, tarmoq uzilib qayta urinish), server ikkinchi to'lov yaratmaydi.
 */
function newKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

const balanceText = (n: number) =>
  n < 0 ? `Qarz: ${formatMoney(-n)} so'm` : n > 0 ? `Oldindan to'langan: ${formatMoney(n)} so'm` : "Balans: 0 so'm";

function SummaryRow({
  label,
  value,
  strong,
  tone,
}: {
  label: string;
  value: string;
  strong?: boolean;
  tone?: 'danger' | 'success';
}) {
  const color = tone === 'danger' ? 'text-danger-ink' : tone === 'success' ? 'text-success-ink' : 'text-fg';
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-fg-2">{label}</span>
      <span className={`whitespace-nowrap ${strong ? 'font-bold' : 'font-semibold'} ${color}`}>{value}</span>
    </div>
  );
}

interface FormProps {
  month: string;
  student: PaymentStudent | null;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
  onReceiptError?: (message: string) => void;
}

function PaymentForm({ month, student: preset, onClose, onSaved, onReceiptError }: FormProps) {
  const uid = useId();
  const [student, setStudent] = useState<PaymentStudent | null>(preset);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<PaymentStudent[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [active, setActive] = useState(0);

  const [lines, setLines] = useState<LineState[]>(() => [newLine(1)]);
  const [nextKey, setNextKey] = useState(2);
  const [forMonth, setForMonth] = useState(month);
  const [notes, setNotes] = useState('');
  const [showDiscount, setShowDiscount] = useState(false);
  const [discount, setDiscount] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [idempotencyKey] = useState(newKey);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [duplicate, setDuplicate] = useState<string | null>(null);

  // O'quvchi qidirish: yozish to'xtagach so'rov yuboriladi, eskirgan javob e'tiborga olinmaydi
  useEffect(() => {
    if (student) return;
    let ignore = false;
    const t = setTimeout(
      () => {
        setSearching(true);
        fetchJson<{ students?: PaymentStudent[] }>(`/api/finance/students?q=${encodeURIComponent(query.trim())}`).then(
          ({ ok, data }) => {
            if (ignore) return;
            setHits(ok ? (data.students ?? []) : []);
            setSearchFailed(!ok);
            setSearching(false);
            setActive(0);
          }
        );
      },
      query.trim() ? 250 : 0
    );
    return () => {
      ignore = true;
      clearTimeout(t);
    };
  }, [query, student]);

  const total = lines.reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const tuitionTotal = lines.reduce((s, l) => s + (creditsTuition(l.purpose) ? Number(l.amount) || 0 : 0), 0);
  const hasTuition = lines.some((l) => creditsTuition(l.purpose));
  const discountNum = Number(discount || 0) || 0;
  const credit = hasTuition ? tuitionTotal + discountNum : 0;

  function pick(h: PaymentStudent) {
    setStudent(h);
    setError('');
    // Tanlangach kursor to'g'ridan-to'g'ri summa maydoniga o'tadi
    setTimeout(() => document.getElementById(`${uid}-amount-${lines[0].key}`)?.focus(), 60);
  }

  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (hits.length === 0) return;
      const next = (active + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length;
      setActive(next);
      document.getElementById(`${uid}-opt-${hits[next].id}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      // Qidiruv maydonida Enter to'lovni emas, tanlovni tasdiqlaydi
      e.preventDefault();
      if (hits[active]) pick(hits[active]);
    }
  }

  function patchLine(key: number, patch: Partial<LineState>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function addLine() {
    setLines((prev) => (prev.length >= MAX_SPLIT_LINES ? prev : [...prev, newLine(nextKey)]));
    setNextKey((k) => k + 1);
  }

  function removeLine(key: number) {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  }

  async function save(confirmDuplicate: boolean): Promise<string | void> {
    if (!student) return "O'quvchini tanlang";
    const payload = lines.map((l) => ({
      amount: Number(l.amount),
      method: l.method,
      methodLabel: l.method === 'OTHER' ? l.methodLabel : undefined,
      purpose: l.purpose,
      groupId: l.groupId || undefined,
    }));
    // Server bilan bir xil qoidalar va xato matnlari (src/lib/payment-rules.ts)
    const parsed = normalizeLines({ lines: payload });
    if (!parsed.ok) return parsed.error;
    const reason = discountReasonFor(discountNum, discountReason);
    if (!reason.ok) return reason.error;

    const { ok, data, error: serverError } = await sendJson<SaveResponse>('/api/finance', 'POST', {
      type: 'payment',
      studentId: student.id,
      forMonth,
      lines: payload,
      discount: discountNum,
      discountReason: discountReason.trim(),
      notes: notes.trim() || undefined,
      idempotencyKey,
      confirmDuplicate,
    });
    if (!ok) {
      // Xuddi shunday to'lov yaqinda kiritilgan: aniq tasdiqlansa, o'sha kalit bilan qayta yuboriladi
      if (data.duplicateWarning) {
        setDuplicate(serverError);
        return;
      }
      return serverError;
    }

    onClose();
    void onSaved();
    // Avto chek: to'lov saqlanishi bilan printerga chiqadi (chek bazada saqlangan, keyin ham chop etiladi)
    if (data.receipt && getAutoReceipt()) {
      printReceipt(data.receipt).catch(() =>
        onReceiptError?.("Chekni chiqarib bo'lmadi, Cheklar bo'limidan qayta chop eting")
      );
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    const err = await save(false);
    setSaving(false);
    if (err) setError(err);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      {/* 1. O'quvchi */}
      {student ? (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-border bg-surface-2 p-3.5">
          <div className="flex items-start gap-3 min-w-0">
            <span
              aria-hidden
              className="shrink-0 w-10 h-10 rounded-full bg-primary-soft text-primary-ink flex items-center justify-center font-bold"
            >
              {student.fullName.trim().charAt(0).toUpperCase() || '?'}
            </span>
            <div className="min-w-0">
              <p className="font-semibold text-fg truncate">{student.fullName}</p>
              <p className="text-xs text-muted">
                {student.studentCode && (
                  <span className="mr-2 font-mono font-semibold text-fg-2">ID: {student.studentCode}</span>
                )}
                {student.phone || "telefon yo'q"}
              </p>
              <p
                className={`text-xs font-semibold mt-0.5 ${student.balance < 0 ? 'text-danger-ink' : 'text-success-ink'}`}
              >
                {balanceText(student.balance)}
              </p>
            </div>
          </div>
          {!preset && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setStudent(null);
                setQuery('');
              }}
            >
              O&apos;zgartirish
            </Button>
          )}
        </div>
      ) : (
        <div>
          <label htmlFor={`${uid}-q`} className="block text-xs font-medium text-fg-2 mb-1">
            O&apos;quvchi <span className="text-danger-ink">*</span>
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden />
            <input
              id={`${uid}-q`}
              role="combobox"
              aria-expanded="true"
              aria-controls={`${uid}-list`}
              aria-autocomplete="list"
              aria-activedescendant={hits[active] ? `${uid}-opt-${hits[active].id}` : undefined}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onSearchKey}
              autoComplete="off"
              placeholder="Ism, telefon yoki o'quvchi ID'si"
              className={`${inputClass} pl-9`}
            />
          </div>
          <ul
            id={`${uid}-list`}
            role="listbox"
            aria-label="O'quvchilar"
            aria-busy={searching}
            className="mt-2 max-h-60 overflow-y-auto rounded-xl border border-border bg-surface divide-y divide-border-subtle"
          >
            {hits.length === 0 ? (
              <li role="presentation" className="px-4 py-6 text-center text-sm text-muted">
                {searching
                  ? 'Qidirilmoqda...'
                  : searchFailed
                    ? "Qidirib bo'lmadi. Qayta urinib ko'ring"
                    : query.trim()
                      ? "O'quvchi topilmadi"
                      : "O'quvchilar yo'q"}
              </li>
            ) : (
              hits.map((h, i) => (
                <li
                  key={h.id}
                  id={`${uid}-opt-${h.id}`}
                  role="option"
                  aria-selected={i === active}
                  onClick={() => pick(h)}
                  onMouseEnter={() => setActive(i)}
                  className={`px-4 py-2.5 cursor-pointer flex items-center justify-between gap-3 ${
                    i === active ? 'bg-primary-soft' : 'hover:bg-surface-2'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-fg truncate">
                      {h.fullName}
                      {h.isActive === false && (
                        <span className="ml-1.5 text-[11px] font-medium text-muted">(faol emas)</span>
                      )}
                    </p>
                    <p className="text-xs text-muted truncate">
                      {h.studentCode ? `ID ${h.studentCode} · ` : ''}
                      {h.phone || "telefon yo'q"}
                      {h.groups.length > 0 ? ` · ${h.groups.map((g) => g.name).join(', ')}` : ''}
                    </p>
                  </div>
                  {h.balance < 0 && (
                    <span className="shrink-0 text-xs font-semibold text-danger-ink">
                      qarz {formatMoney(-h.balance)}
                    </span>
                  )}
                </li>
              ))
            )}
          </ul>
        </div>
      )}

      {/* 2. To'lov qatorlari (bir nechta qator = bo'lib to'lash: masalan, naqd + karta) */}
      <div className="space-y-3">
        {lines.map((l, i) => (
          <div key={l.key} className="rounded-xl border border-border bg-surface p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-fg-2">{lines.length > 1 ? `${i + 1}-qator` : "To'lov"}</p>
              {lines.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeLine(l.key)}
                  aria-label={`${i + 1}-qatorni olib tashlash`}
                  className="p-1.5 rounded-lg text-muted hover:text-danger-ink hover:bg-danger-soft cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" aria-hidden />
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor={`${uid}-amount-${l.key}`}
                  className="block text-xs font-medium text-fg-2 mb-1"
                >
                  Summa (so&apos;m) <span className="text-danger-ink">*</span>
                </label>
                <MoneyInput
                  id={`${uid}-amount-${l.key}`}
                  className={inputClass}
                  placeholder="Masalan: 260 000"
                  value={l.amount}
                  onChange={(v) => patchLine(l.key, { amount: v })}
                />
              </div>
              <Field label="To'lov usuli">
                {(id) => (
                  <Select
                    id={id}
                    value={l.method}
                    onChange={(e) => patchLine(l.key, { method: e.target.value as PaymentMethodKey })}
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {METHOD_LABELS[m]}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              {l.method === 'OTHER' && (
                <Field
                  label="Usul nomi"
                  required
                  className="sm:col-span-2"
                  hint="Hisobotda shu nom bilan alohida ko'rinadi"
                >
                  {(id, describedBy) => (
                    <Input
                      id={id}
                      aria-describedby={describedBy}
                      value={l.methodLabel}
                      maxLength={CUSTOM_LABEL_MAX}
                      placeholder="Masalan: Apelsin, Humo, Paynet"
                      onChange={(e) => patchLine(l.key, { methodLabel: e.target.value })}
                    />
                  )}
                </Field>
              )}
              <Field label="Maqsad">
                {(id) => (
                  <Select
                    id={id}
                    value={l.purpose}
                    onChange={(e) => patchLine(l.key, { purpose: e.target.value as PaymentPurposeKey })}
                  >
                    {PAYMENT_PURPOSES.map((p) => (
                      <option key={p} value={p}>
                        {PURPOSE_LABELS[p]}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field
                label="Guruh (ixtiyoriy)"
                hint={creditsTuition(l.purpose) ? "Faqat hisobot uchun belgi: balansga ta'sir qilmaydi" : undefined}
              >
                {(id, describedBy) => (
                  <Select
                    id={id}
                    aria-describedby={describedBy}
                    value={l.groupId}
                    disabled={!student || student.groups.length === 0}
                    onChange={(e) => patchLine(l.key, { groupId: e.target.value })}
                  >
                    <option value="">— Guruhsiz —</option>
                    {student?.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            {!creditsTuition(l.purpose) && (
              <p className="text-xs text-muted">
                Bu to&apos;lov kirim hisoblanadi, lekin o&apos;quvchining o&apos;qish qarzini yopmaydi.
              </p>
            )}
          </div>
        ))}
        {lines.length < MAX_SPLIT_LINES && (
          <Button variant="soft" size="sm" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={addLine}>
            Boshqa usul bilan ham to&apos;lash (bo&apos;lib to&apos;lash)
          </Button>
        )}
      </div>

      {/* 3. Oy, izoh, chegirma */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Qaysi oy uchun" required>
          {(id) => <Input id={id} type="month" value={forMonth} onChange={(e) => setForMonth(e.target.value)} />}
        </Field>
        <Field label="Izoh (ixtiyoriy)">
          {(id) => (
            <Input
              id={id}
              value={notes}
              maxLength={1000}
              placeholder="Masalan: kvitansiya raqami"
              onChange={(e) => setNotes(e.target.value)}
            />
          )}
        </Field>
      </div>

      {showDiscount ? (
        <div className="rounded-xl border border-border bg-surface-2/50 p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-fg-2">Chegirma</p>
            <button
              type="button"
              onClick={() => {
                setShowDiscount(false);
                setDiscount('');
                setDiscountReason('');
              }}
              className="text-xs font-medium text-muted hover:text-fg cursor-pointer"
            >
              Olib tashlash
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field
              label="Chegirma summasi (so'm)"
              hint="Pul olinmaydi, lekin o'quvchi balansiga yoziladi"
              error={!hasTuition && discountNum > 0 ? "Chegirma faqat o'qish to'lovi uchun beriladi" : undefined}
            >
              {(id, describedBy) => (
                <MoneyInput
                  id={id}
                  aria-describedby={describedBy}
                  className={inputClass}
                  placeholder="0"
                  value={discount}
                  onChange={setDiscount}
                />
              )}
            </Field>
            <Field label="Chegirma sababi" required={discountNum > 0}>
              {(id) => (
                <Input
                  id={id}
                  value={discountReason}
                  maxLength={200}
                  placeholder="Masalan: aka-uka chegirmasi"
                  onChange={(e) => setDiscountReason(e.target.value)}
                />
              )}
            </Field>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setShowDiscount(true)}
          className="text-sm font-semibold text-primary-ink hover:underline cursor-pointer"
        >
          + Chegirma berish
        </button>
      )}

      {/* 4. Xulosa */}
      <div
        className="rounded-xl bg-surface-2 border border-border-subtle p-3.5 text-sm space-y-1.5"
        aria-live="polite"
      >
        <SummaryRow label="Qabul qilinadigan pul" value={`${formatMoney(total)} so'm`} strong />
        {discountNum > 0 && <SummaryRow label="Chegirma (pul emas)" value={`${formatMoney(discountNum)} so'm`} />}
        {student && (
          <>
            <SummaryRow label="O'qish balansiga yoziladi" value={`+${formatMoney(credit)} so'm`} />
            <SummaryRow
              label="Balans"
              value={`${formatMoney(student.balance)} → ${formatMoney(student.balance + credit)} so'm`}
              tone={student.balance + credit < 0 ? 'danger' : 'success'}
            />
          </>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm"
        >
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3">
        <Button variant="secondary" onClick={onClose}>
          Bekor qilish
        </Button>
        <Button type="submit" variant="success" loading={saving} disabled={!student} className="px-5">
          To&apos;lovni saqlash
        </Button>
      </div>

      <ConfirmDialog
        open={!!duplicate}
        title="Takroriy to'lov bo'lishi mumkin"
        confirmLabel="Baribir saqlash"
        danger={false}
        onClose={() => setDuplicate(null)}
        onConfirm={async () => save(true)}
        message={duplicate}
      />
    </form>
  );
}

/**
 * To'lov qabul qilish oynasi (Moliya sahifasi va o'quvchi profili uchun bitta umumiy):
 * o'quvchini qidirib tanlash (oldindan tanlanmaydi), bo'lib to'lash (naqd + karta ...), usul/maqsad/guruh,
 * chegirma (sabab bilan), takror yuborishdan himoya va avto chek.
 */
export default function PaymentModal({
  open,
  onClose,
  month,
  student,
  onSaved,
  onReceiptError,
}: {
  open: boolean;
  onClose: () => void;
  /** "Qaysi oy uchun" maydonining boshlang'ich qiymati (YYYY-MM) */
  month: string;
  /** Berilsa, o'quvchi oldindan tanlangan va almashtirib bo'lmaydi (o'quvchi profilidan ochilganda) */
  student?: PaymentStudent | null;
  /** To'lov saqlangach: ro'yxat/balansni yangilash */
  onSaved: () => void | Promise<void>;
  /** Avto chekni chiqarib bo'lmasa */
  onReceiptError?: (message: string) => void;
}) {
  // Oyna yopilganda forma butunlay o'chadi: qayta ochilganda toza holat va yangi takror-himoya kaliti
  return (
    <Modal open={open} title="To'lov qabul qilish" onClose={onClose} size="lg">
      <PaymentForm
        month={month}
        student={student ?? null}
        onClose={onClose}
        onSaved={onSaved}
        onReceiptError={onReceiptError}
      />
    </Modal>
  );
}
