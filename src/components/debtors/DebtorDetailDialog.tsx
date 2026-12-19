'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Tabs from '@/components/ui/Tabs';
import { Badge, type Tone } from '@/components/ui/Badge';
import { Field, inputClass } from '@/components/ui/Field';
import MoneyInput from '@/components/ui/MoneyInput';
import { fmtDate, fmtIsoDate, fmtMoney } from '@/components/student/parts';
import { AGING_BUCKETS, CONTACT_CHANNELS, CONTACT_CHANNEL_LABELS, type AgingKey, type ContactChannel } from '@/lib/debt-aging';
import { CONTACT_STATUSES, CONTACT_STATUS_LABELS, type ContactStatus } from '@/lib/billing';

export const STATUS_TONE: Record<ContactStatus, Tone> = {
  NONE: 'neutral',
  NO_ANSWER: 'warning',
  CALLED: 'info',
  PROMISED: 'success',
  PARTIAL: 'primary',
  POSTPONED: 'warning',
  RESOLVED: 'success',
  REFUSED: 'danger',
};

interface Detail {
  student: { id: string; fullName: string; phone: string | null; studentCode: string | null };
  debt: number;
  today: string;
  graceDays: number;
  ageDays: number;
  oldestDue: string | null;
  agingBucket: AgingKey;
  state: {
    contactStatus: ContactStatus;
    note: string | null;
    responsibleId: string | null;
    responsibleName: string | null;
    lastContactAt: string | null;
    nextContactAt: string | null;
    promisedDate: string | null;
    promisedAmount: number | null;
    followUpDue: boolean;
    brokenPromise: boolean;
  };
  unpaid: {
    id: string;
    kind: string;
    period: string | null;
    groupName: string | null;
    comment: string | null;
    amount: number;
    unpaid: number;
    due: string;
    overdueDays: number;
    bucket: AgingKey;
  }[];
  opening: { id: string; date: string | null; amount: number; unpaid: number; paid: number; comment: string | null }[];
  openingTotal: number;
  openingUnpaid: number;
  payments: {
    id: string;
    amount: number;
    discount: number;
    methodLabel: string | null;
    method: string;
    paidAt: string;
    forMonth: string;
    afterContact: boolean;
  }[];
  contacts: {
    id: string;
    channel: ContactChannel;
    status: ContactStatus | null;
    statusLabel: string | null;
    note: string | null;
    promisedDate: string | null;
    promisedAmount: number | null;
    nextContactAt: string | null;
    debtAtTime: number;
    actorName: string | null;
    createdAt: string;
  }[];
  reminders: { id: string; channel: string; status: string; recipientType: string; createdAt: string }[];
  managers: { id: string; fullName: string; role: string }[];
}

type TabKey = 'contact' | 'debt' | 'payments' | 'history';

const bucketLabel = (k: AgingKey) => AGING_BUCKETS.find((b) => b.key === k)?.label ?? k;

/** Qarzdor kartochkasi: bog'lanishni yozish, qarz tafsiloti, eski qarz, to'lovlar va to'liq tarix */
export default function DebtorDetailDialog({
  studentId,
  canEdit,
  onClose,
  onChanged,
}: {
  studentId: string | null;
  canEdit: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('contact');
  const [reload, setReload] = useState(0);

  const [status, setStatus] = useState('');
  const [channel, setChannel] = useState<ContactChannel>('CALL');
  const [note, setNote] = useState('');
  const [promisedDate, setPromisedDate] = useState('');
  const [promisedAmount, setPromisedAmount] = useState('');
  const [nextContactAt, setNextContactAt] = useState('');
  const [responsible, setResponsible] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!studentId) return;
    let ignore = false;
    fetchJson<Detail & { error?: string }>(`/api/finance/debtors/${studentId}`).then(({ ok, data }) => {
      if (ignore) return;
      if (ok) {
        setDetail(data);
        setStatus(data.state.contactStatus);
        setResponsible(data.state.responsibleId ?? '');
        setPromisedDate(data.state.promisedDate ?? '');
        setPromisedAmount(data.state.promisedAmount ? String(data.state.promisedAmount) : '');
        setNextContactAt(data.state.nextContactAt ?? '');
        setError('');
      } else {
        setError(data.error || "Yuklab bo'lmadi");
      }
      setLoaded(studentId);
    });
    return () => {
      ignore = true;
    };
  }, [studentId, reload]);

  async function save() {
    if (!detail) return;
    setSaving(true);
    setError('');
    const body: Record<string, unknown> = { channel, note };
    if (status) body.contactStatus = status;
    if (promisedDate) body.promisedDate = promisedDate;
    if (promisedAmount) body.promisedAmount = Number(promisedAmount);
    if (nextContactAt) body.nextContactAt = nextContactAt;
    body.responsibleId = responsible || null;
    const res = await sendJson(`/api/finance/debtors/${detail.student.id}`, 'POST', body);
    setSaving(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setNote('');
    setReload((n) => n + 1);
    onChanged();
  }

  function close() {
    setDetail(null);
    setLoaded(null);
    setTab('contact');
    setError('');
    setNote('');
    onClose();
  }

  const open = !!studentId;
  const ready = detail && loaded === studentId;

  return (
    <Modal open={open} title={ready ? `Qarzdor: ${detail.student.fullName}` : 'Qarzdor'} onClose={close} size="lg">
      {!ready ? (
        error ? (
          <p role="alert" className="text-sm text-danger-ink">
            {error}
          </p>
        ) : (
          <div className="h-24 rounded-xl skeleton-shimmer" />
        )
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="font-bold text-danger-ink">-{fmtMoney(detail.debt)} so&apos;m</span>
            <span className="text-fg-2">
              Qarz yoshi: <b>{detail.ageDays > 0 ? `${detail.ageDays} kun` : 'muddati kelmagan'}</b>
              {detail.oldestDue && <span className="text-muted"> (eng eski muddat {fmtDate(detail.oldestDue)})</span>}
            </span>
            <Badge tone={STATUS_TONE[detail.state.contactStatus]}>{CONTACT_STATUS_LABELS[detail.state.contactStatus]}</Badge>
            {detail.state.brokenPromise && <Badge tone="danger">Va&apos;da buzilgan</Badge>}
            {detail.state.followUpDue && <Badge tone="warning">Bog&apos;lanish vaqti keldi</Badge>}
            <Link href={`/dashboard/students/${detail.student.id}?tab=payments`} className="text-primary-ink hover:underline ml-auto">
              O&apos;quvchi profili
            </Link>
          </div>
          <div className="text-xs text-muted">
            {detail.student.studentCode && <>ID {detail.student.studentCode} · </>}
            {detail.student.phone || 'telefon yo‘q'} · Mas&apos;ul: {detail.state.responsibleName || 'belgilanmagan'} · Oxirgi bog&apos;lanish:{' '}
            {fmtIsoDate(detail.state.lastContactAt)} · Keyingi: {fmtDate(detail.state.nextContactAt)}
            {detail.state.promisedDate && (
              <>
                {' '}
                · Va&apos;da: {fmtDate(detail.state.promisedDate)}
                {detail.state.promisedAmount ? ` (${fmtMoney(detail.state.promisedAmount)} so'm)` : ''}
              </>
            )}
          </div>

          <Tabs<TabKey>
            label="Qarzdor bo'limlari"
            value={tab}
            onChange={setTab}
            items={[
              { value: 'contact', label: "Bog'lanish" },
              { value: 'debt', label: 'Qarz tafsiloti', count: detail.unpaid.length },
              { value: 'payments', label: "To'lovlar", count: detail.payments.length },
              { value: 'history', label: 'Tarix', count: detail.contacts.length },
            ]}
          />

          {tab === 'contact' && (
            <div className="space-y-3">
              {detail.state.note && (
                <p className="text-sm bg-surface-2 rounded-xl px-3.5 py-2.5 text-fg-2">
                  <span className="text-xs text-muted block">Joriy izoh</span>
                  {detail.state.note}
                </p>
              )}
              {canEdit ? (
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Bog'lanish holati">
                    {(id) => (
                      <select id={id} value={status} onChange={(e) => setStatus(e.target.value)} className={inputClass}>
                        {CONTACT_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {CONTACT_STATUS_LABELS[s]}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                  <Field label="Kanal">
                    {(id) => (
                      <select id={id} value={channel} onChange={(e) => setChannel(e.target.value as ContactChannel)} className={inputClass}>
                        {CONTACT_CHANNELS.filter((c) => c !== 'REMINDER').map((c) => (
                          <option key={c} value={c}>
                            {CONTACT_CHANNEL_LABELS[c]}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                  <Field label="Mas'ul menejer">
                    {(id) => (
                      <select id={id} value={responsible} onChange={(e) => setResponsible(e.target.value)} className={inputClass}>
                        <option value="">Belgilanmagan</option>
                        {detail.managers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.fullName}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                  <Field label="Keyingi bog'lanish sanasi">
                    {(id) => (
                      <input id={id} type="date" min={detail.today} value={nextContactAt} onChange={(e) => setNextContactAt(e.target.value)} className={inputClass} />
                    )}
                  </Field>
                  <Field label="To'lov va'dasi sanasi" hint={status === 'PROMISED' ? "Majburiy: 'To'lashga va'da berdi' holatida" : undefined}>
                    {(id) => (
                      <input id={id} type="date" value={promisedDate} onChange={(e) => setPromisedDate(e.target.value)} className={inputClass} />
                    )}
                  </Field>
                  <Field label="Va'da qilingan summa (so'm)">
                    {(id) => <MoneyInput id={id} value={promisedAmount} onChange={setPromisedAmount} className={inputClass} placeholder="ixtiyoriy" />}
                  </Field>
                  <Field label="Izoh" className="sm:col-span-2">
                    {(id) => (
                      <textarea
                        id={id}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        rows={3}
                        maxLength={1000}
                        placeholder="Masalan: 20-sanagacha to'laydi"
                        className={inputClass}
                      />
                    )}
                  </Field>
                  {error && (
                    <p role="alert" className="sm:col-span-2 text-sm text-danger-ink">
                      {error}
                    </p>
                  )}
                  <div className="sm:col-span-2 flex justify-end gap-2">
                    <Button variant="secondary" onClick={close}>
                      Yopish
                    </Button>
                    <Button loading={saving} onClick={save}>
                      Bog&apos;lanishni saqlash
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted">Bog&apos;lanish yozish huquqingiz yo&apos;q.</p>
              )}
            </div>
          )}

          {tab === 'debt' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold mb-1.5">To&apos;lanmagan hisoblar (eng eskisidan)</h3>
                {detail.unpaid.length === 0 ? (
                  <p className="text-sm text-muted">Hisoblar topilmadi.</p>
                ) : (
                  <ul className="divide-y divide-border-subtle text-sm border border-border rounded-xl overflow-hidden">
                    {detail.unpaid.map((u) => (
                      <li key={u.id} className="px-3.5 py-2 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        <span className="font-medium">{u.groupName || (u.kind === 'OPENING' ? 'Eski qarz' : u.kind)}</span>
                        <span className="text-xs text-muted">{u.period || '—'}</span>
                        <span className="text-xs text-muted">muddat {fmtDate(u.due)}</span>
                        <Badge tone={u.overdueDays > 30 ? 'danger' : u.overdueDays > 0 ? 'warning' : 'neutral'}>
                          {u.overdueDays > 0 ? `${u.overdueDays} kun · ${bucketLabel(u.bucket)}` : 'muddati kelmagan'}
                        </Badge>
                        <span className="ml-auto font-semibold text-danger-ink whitespace-nowrap">
                          -{fmtMoney(u.unpaid)}
                          {u.unpaid !== u.amount && <span className="text-xs text-muted font-normal"> / {fmtMoney(u.amount)}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-xs text-muted mt-1.5">
                  Qoldiq eng eski hisobdan boshlab yopiladi. Muddat = davr boshi + {detail.graceDays} kun imtiyoz.
                </p>
              </div>
              <div>
                <h3 className="text-sm font-semibold mb-1.5">Eski qarz tafsiloti</h3>
                {detail.opening.length === 0 ? (
                  <p className="text-sm text-muted">Eski (boshlang&apos;ich) qarz kiritilmagan.</p>
                ) : (
                  <>
                    <ul className="divide-y divide-border-subtle text-sm border border-border rounded-xl overflow-hidden">
                      {detail.opening.map((o) => (
                        <li key={o.id} className="px-3.5 py-2 flex flex-wrap items-center gap-x-3">
                          <span>{fmtDate(o.date)}</span>
                          <span className="text-xs text-muted">{o.comment || ''}</span>
                          <span className="ml-auto whitespace-nowrap">
                            {fmtMoney(o.amount)} · to&apos;langan {fmtMoney(o.paid)} ·{' '}
                            <b className="text-danger-ink">qoldiq {fmtMoney(o.unpaid)}</b>
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p className="text-xs text-muted mt-1.5">
                      Jami eski qarz {fmtMoney(detail.openingTotal)}, qoldig&apos;i {fmtMoney(detail.openingUnpaid)} so&apos;m.
                    </p>
                  </>
                )}
              </div>
            </div>
          )}

          {tab === 'payments' && (
            <div>
              {detail.payments.length === 0 ? (
                <p className="text-sm text-muted">To&apos;lovlar yo&apos;q.</p>
              ) : (
                <ul className="divide-y divide-border-subtle text-sm border border-border rounded-xl overflow-hidden">
                  {detail.payments.map((p) => (
                    <li key={p.id} className="px-3.5 py-2 flex flex-wrap items-center gap-x-3">
                      <span>{fmtIsoDate(p.paidAt)}</span>
                      <span className="text-xs text-muted">{p.methodLabel || p.method}</span>
                      <span className="text-xs text-muted">{p.forMonth}</span>
                      {p.afterContact && <Badge tone="success">Bog&apos;lanishdan keyin</Badge>}
                      <span className="ml-auto font-semibold text-success-ink whitespace-nowrap">+{fmtMoney(p.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {tab === 'history' && (
            <div className="space-y-3">
              {detail.contacts.length === 0 ? (
                <p className="text-sm text-muted">Bog&apos;lanish tarixi bo&apos;sh.</p>
              ) : (
                <ol className="space-y-2">
                  {detail.contacts.map((c) => (
                    <li key={c.id} className="border border-border rounded-xl px-3.5 py-2.5 text-sm">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="font-medium">{fmtIsoDate(c.createdAt)}</span>
                        <Badge>{CONTACT_CHANNEL_LABELS[c.channel] ?? c.channel}</Badge>
                        {c.status && <Badge tone={STATUS_TONE[c.status]}>{c.statusLabel}</Badge>}
                        <span className="text-xs text-muted ml-auto">
                          {c.actorName || '—'} · qarz {fmtMoney(c.debtAtTime)}
                        </span>
                      </div>
                      {c.note && <p className="mt-1 text-fg-2">{c.note}</p>}
                      {(c.promisedDate || c.nextContactAt) && (
                        <p className="mt-0.5 text-xs text-muted">
                          {c.promisedDate && <>Va&apos;da: {fmtDate(c.promisedDate)}{c.promisedAmount ? ` (${fmtMoney(c.promisedAmount)})` : ''} </>}
                          {c.nextContactAt && <>Keyingi: {fmtDate(c.nextContactAt)}</>}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
              {detail.reminders.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold mb-1.5">Yuborilgan eslatmalar</h3>
                  <ul className="text-xs text-muted space-y-0.5">
                    {detail.reminders.map((r) => (
                      <li key={r.id}>
                        {fmtIsoDate(r.createdAt)} · {r.channel} · {r.recipientType === 'PARENT' ? 'ota-ona' : "o'quvchi"} · {r.status}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
