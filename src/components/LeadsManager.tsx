'use client';

import { useEffect, useState } from 'react';
import type { LeadSource, LeadStatus } from '@prisma/client';
import { Loader2, Megaphone, Phone, Plus, Search } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import FormModal, { type FormValues } from '@/components/ui/FormModal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import RowActions from '@/components/ui/RowActions';
import ExcelTools from '@/components/ExcelTools';
import { PageTitle } from '@/components/ui/PageHeader';
import StatCard from '@/components/ui/StatCard';

interface LeadRow {
  id: string;
  fullName: string;
  phone: string;
  courseName: string | null;
  source: LeadSource;
  status: LeadStatus;
  notes: string | null;
}

const STAGES: { key: LeadStatus; label: string; color: string }[] = [
  { key: 'NEW', label: 'Yangi', color: 'border-t-primary' },
  { key: 'CONTACTED', label: "Bog'lanildi", color: 'border-t-warning' },
  { key: 'TRIAL', label: 'Sinov darsi', color: 'border-t-primary' },
  { key: 'ENROLLED', label: "O'quvchi bo'ldi", color: 'border-t-success' },
  { key: 'LOST', label: 'Rad etildi', color: 'border-t-danger' },
];

const SOURCE_LABELS: Record<LeadSource, string> = {
  INSTAGRAM: 'Instagram',
  TELEGRAM: 'Telegram',
  PHONE: 'Telefon',
  REFERRAL: 'Tavsiya',
  OTHER: 'Boshqa',
};

export default function LeadsManager({ canManage }: { canManage: boolean }) {
  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [courseName, setCourseName] = useState('');
  const [source, setSource] = useState<LeadSource>('INSTAGRAM');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    let ignore = false;
    fetchJson<{ leads?: LeadRow[] }>('/api/leads').then(({ ok, data }) => {
      if (ignore) return;
      if (ok) setLeads(data.leads || []);
      setLoading(false);
    });
    return () => {
      ignore = true;
    };
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, phone, courseName, source, notes }),
      });
      const data = await res.json();
      if (res.ok) {
        setLeads((prev) => [data.lead, ...prev]);
        setFullName('');
        setPhone('');
        setCourseName('');
        setNotes('');
        setShowForm(false);
      }
    } finally {
      setSubmitting(false);
    }
  }

  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<LeadRow | null>(null);
  const [removing, setRemoving] = useState<LeadRow | null>(null);
  const [actionError, setActionError] = useState('');

  async function handleStatusChange(id: string, status: LeadStatus) {
    const previous = leads;
    setActionError('');
    setLeads((prev) => prev.map((l) => (l.id === id ? { ...l, status } : l)));
    const { ok, error } = await sendJson('/api/leads', 'PATCH', { id, status });
    if (!ok) {
      setLeads(previous);
      setActionError(error);
    }
  }

  async function saveEdit(values: FormValues) {
    if (!editing) return;
    const { ok, data, error } = await sendJson<{ lead: LeadRow }>('/api/leads', 'PATCH', {
      id: editing.id,
      ...values,
    });
    if (!ok) return error;
    setLeads((prev) => prev.map((l) => (l.id === data.lead.id ? data.lead : l)));
    setEditing(null);
  }

  async function confirmRemove() {
    if (!removing) return;
    const { ok, error } = await sendJson(`/api/leads?id=${removing.id}`, 'DELETE');
    if (!ok) return error;
    setLeads((prev) => prev.filter((l) => l.id !== removing.id));
  }

  const q = query.trim().toLowerCase();
  const visibleLeads = q
    ? leads.filter((l) =>
        [l.fullName, l.phone, l.courseName, l.notes]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))
      )
    : leads;

  const sourceCounts = (['INSTAGRAM', 'TELEGRAM', 'PHONE', 'REFERRAL'] as LeadSource[]).map(
    (s) => ({
      source: s,
      label: SOURCE_LABELS[s],
      count: leads.filter((l) => l.source === s).length,
    })
  );

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <PageTitle
          icon={<Megaphone />}
          title="Lidlar va Savdo voronkasi"
          description="Instagram, Telegram va telefondan kelgan murojaatlarni nazorat qiling."
        />

        {canManage && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Yangi lid
          </button>
        )}
      </div>

      <ExcelTools
        exports={[{ label: 'Lidlar (.xlsx)', href: '/api/excel/export?type=leads' }]}
        imports={
          canManage
            ? [
                {
                  value: 'leads',
                  label: 'Lidlar',
                  templateHref: '/api/excel/export?type=template&target=leads',
                },
              ]
            : []
        }
        onImported={() => {
          fetchJson<{ leads?: LeadRow[] }>('/api/leads').then(({ ok, data }) => {
            if (ok) setLeads(data.leads || []);
          });
        }}
      />

      {/* Manbalar bo'yicha tezkor statistika */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        {sourceCounts.map((item) => (
          <StatCard key={item.source} label={item.label} value={item.count} />
        ))}
      </div>

      {showForm && canManage && (
        <form
          onSubmit={handleCreate}
          className="bg-surface p-6 rounded-2xl border border-border shadow-sm space-y-4 animate-fade-in-up"
        >
          <h2 className="text-base font-bold text-fg">Yangi murojaat (Lid)</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <input aria-label="Mijoz ismi"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Mijoz ismi *"
              className="px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <input aria-label="Telefon (+998...)"
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Telefon (+998...) *"
              className="px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <input aria-label="Qiziqqan kursi (IELTS)"
              type="text"
              value={courseName}
              onChange={(e) => setCourseName(e.target.value)}
              placeholder="Qiziqqan kursi (IELTS)"
              className="px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <select aria-label="Manba"
              value={source}
              onChange={(e) => setSource(e.target.value as LeadSource)}
              className="px-3.5 py-2 rounded-xl border border-border text-sm bg-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            >
              {Object.entries(SOURCE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  Manba: {v}
                </option>
              ))}
            </select>
            <input aria-label="Izoh"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Izoh (masalan: kechki guruhga qiziqdi)"
              className="sm:col-span-2 lg:col-span-4 px-3.5 py-2 rounded-xl border border-border text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-xl border border-border text-sm font-medium text-fg-2 cursor-pointer"
            >
              Bekor qilish
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Saqlash
            </button>
          </div>
        </form>
      )}

      {/* Kanban voronka */}
      <div className="relative">
        <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ism, telefon, kurs yoki izoh bo'yicha qidirish..."
          aria-label="Lidlarni qidirish"
          className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-border bg-surface text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
        />
      </div>

      {actionError && (
        <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
          {actionError}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {STAGES.map((s) => (
            <div key={s.key} className="h-56 rounded-2xl skeleton-shimmer" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {STAGES.map((stage) => {
            const stageLeads = visibleLeads.filter((l) => l.status === stage.key);
            return (
              <div
                key={stage.key}
                className={`bg-surface-3/70 rounded-2xl p-3 border border-border border-t-4 ${stage.color} space-y-3`}
              >
                <div className="flex items-center justify-between px-1">
                  <h3 className="text-xs font-bold text-fg uppercase tracking-wide">
                    {stage.label}
                  </h3>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-surface text-fg-2">
                    {stageLeads.length}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {stageLeads.length === 0 ? (
                    <p className="text-xs text-muted text-center py-6">
                      Bo&apos;sh
                    </p>
                  ) : (
                    stageLeads.map((lead) => (
                      <div
                        key={lead.id}
                        className="bg-surface p-3.5 rounded-xl border border-border shadow-xs space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-bold text-sm text-fg break-words min-w-0">
                            {lead.fullName}
                          </p>
                          <span className="shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary-soft text-primary-ink">
                            {SOURCE_LABELS[lead.source]}
                          </span>
                        </div>
                        <a
                          href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`}
                          className="text-xs text-fg-2 hover:text-primary-ink flex items-center gap-1 w-fit"
                        >
                          <Phone className="w-3 h-3 text-muted" />
                          {lead.phone}
                        </a>
                        {lead.courseName && (
                          <p className="text-xs text-primary-ink font-medium">
                            {lead.courseName}
                          </p>
                        )}
                        {lead.notes && (
                          <p className="text-[11px] text-muted line-clamp-2">
                            {lead.notes}
                          </p>
                        )}
                        {canManage && (
                          <div className="flex items-center gap-1 pt-1">
                          <select
                            value={lead.status}
                            aria-label="Bosqichni o'zgartirish"
                            onChange={(e) =>
                              handleStatusChange(lead.id, e.target.value as LeadStatus)
                            }
                            className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-border text-xs bg-surface-2 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                          >
                            {STAGES.map((st) => (
                              <option key={st.key} value={st.key}>
                                {st.label}
                              </option>
                            ))}
                          </select>
                          <RowActions
                            onEdit={() => setEditing(lead)}
                            onDelete={() => setRemoving(lead)}
                          />
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <FormModal
        open={!!editing}
        title="Lidni tahrirlash"
        onClose={() => setEditing(null)}
        onSubmit={saveEdit}
        initial={{
          fullName: editing?.fullName || '',
          phone: editing?.phone || '',
          courseName: editing?.courseName || '',
          source: editing?.source || 'INSTAGRAM',
          status: editing?.status || 'NEW',
          notes: editing?.notes || '',
        }}
        fields={[
          { name: 'fullName', label: 'Mijoz ismi', required: true },
          { name: 'phone', label: 'Telefon', type: 'tel', required: true },
          { name: 'courseName', label: 'Qiziqqan kursi' },
          {
            name: 'source',
            label: 'Manba',
            type: 'select',
            options: (Object.keys(SOURCE_LABELS) as LeadSource[]).map((k) => ({
              value: k,
              label: SOURCE_LABELS[k],
            })),
          },
          {
            name: 'status',
            label: 'Bosqich',
            type: 'select',
            options: STAGES.map((st) => ({ value: st.key, label: st.label })),
          },
          { name: 'notes', label: 'Izoh', type: 'textarea' },
        ]}
      />
      <ConfirmDialog
        open={!!removing}
        title="Lidni o'chirish"
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemove}
        message={
          <>
            <b className="text-fg">{removing?.fullName}</b> ({removing?.phone}) lidi
            o&apos;chiriladi.
          </>
        }
      />
    </div>
  );
}
