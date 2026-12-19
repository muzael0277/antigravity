'use client';

/** Ota-ona va vasiylar: bir nechta kontakt, asosiy kontakt belgisi; hamda bog'langan ota-ona hisoblari */
import { useState } from 'react';
import { Plus, Star } from 'lucide-react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Modal from '@/components/ui/Modal';
import { Input, Select } from '@/components/ui/Field';
import { Badge } from '@/components/ui/Badge';
import RowActions from '@/components/ui/RowActions';
import { sendJson } from '@/lib/fetch-json';
import { GUARDIAN_RELATIONS, GUARDIAN_RELATION_LABELS, MAX_GUARDIANS, type GuardianRelation } from '@/lib/student-profile';
import { Card, ErrorBox } from './parts';
import type { Guardian, Profile } from './types';

export default function GuardiansCard({
  studentId,
  guardians,
  parentAccounts,
  canEdit,
  onChanged,
}: {
  studentId: string;
  guardians: Guardian[];
  parentAccounts: Profile['parentAccounts'];
  canEdit: boolean;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<Guardian | 'new' | null>(null);
  const [removing, setRemoving] = useState<Guardian | null>(null);
  const [error, setError] = useState('');

  async function makePrimary(g: Guardian) {
    setError('');
    const r = await sendJson(`/api/students/${studentId}/guardians/${g.id}`, 'PATCH', { isPrimary: true });
    if (!r.ok) setError(r.error);
    else onChanged();
  }

  return (
    <Card
      title={`Ota-ona va vasiylar (${guardians.length})`}
      action={
        canEdit && guardians.length < MAX_GUARDIANS ? (
          <Button size="sm" variant="secondary" icon={<Plus className="w-4 h-4" />} onClick={() => setEditing('new')}>
            Qo&apos;shish
          </Button>
        ) : undefined
      }
    >
      <div className="p-5 space-y-3">
        {error && <ErrorBox>{error}</ErrorBox>}
        {guardians.length === 0 ? (
          <p className="text-sm text-muted">Ota-ona yoki vasiy kontakti kiritilmagan.</p>
        ) : (
          <ul className="space-y-3">
            {guardians.map((g) => (
              <li key={g.id} className="rounded-xl border border-border-subtle p-3 flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-fg flex flex-wrap items-center gap-2">
                    {g.fullName}
                    <Badge>{GUARDIAN_RELATION_LABELS[g.relation as GuardianRelation] ?? g.relation}</Badge>
                    {g.isPrimary && <Badge tone="primary">Asosiy</Badge>}
                  </p>
                  <p className="text-xs text-fg-2 mt-1 break-words">
                    {[g.phone, g.phone2].filter(Boolean).join(' · ') || '—'}
                    {g.workplace && ` · ${g.workplace}`}
                  </p>
                  {g.notes && <p className="text-xs text-muted mt-1 break-words">{g.notes}</p>}
                </div>
                {canEdit && (
                  <RowActions onEdit={() => setEditing(g)} onDelete={() => setRemoving(g)}>
                    {!g.isPrimary && (
                      <button
                        type="button"
                        onClick={() => makePrimary(g)}
                        title="Asosiy qilish"
                        aria-label="Asosiy qilish"
                        className="p-2 rounded-lg text-muted hover:text-primary-ink hover:bg-primary-soft transition cursor-pointer"
                      >
                        <Star className="w-4 h-4" />
                      </button>
                    )}
                  </RowActions>
                )}
              </li>
            ))}
          </ul>
        )}

        {parentAccounts.length > 0 && (
          <div className="pt-3 border-t border-border-subtle">
            <p className="text-xs font-medium text-muted mb-2">Bog&apos;langan ota-ona hisoblari (tizimga kira oladi)</p>
            <ul className="space-y-1.5">
              {parentAccounts.map((p) => (
                <li key={p.id} className="text-sm flex flex-wrap items-center gap-2">
                  <span className="font-medium text-fg">{p.fullName}</span>
                  <span className="text-xs text-muted">{p.phone || p.email || '—'}</span>
                  {!p.isActive && <Badge tone="warning">Faol emas</Badge>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <GuardianDialog
        target={editing}
        studentId={studentId}
        isFirst={guardians.length === 0}
        onClose={() => setEditing(null)}
        onSaved={onChanged}
      />
      <ConfirmDialog
        open={!!removing}
        title="Kontaktni o'chirish"
        message={`${removing?.fullName ?? ''} kontakti o'chiriladi.`}
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          const r = await sendJson(`/api/students/${studentId}/guardians/${removing.id}`, 'DELETE');
          if (!r.ok) return r.error;
          onChanged();
        }}
      />
    </Card>
  );
}

function GuardianDialog({
  target,
  studentId,
  isFirst,
  onClose,
  onSaved,
}: {
  target: Guardian | 'new' | null;
  studentId: string;
  isFirst: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Modal open={!!target} title={target === 'new' ? "Ota-ona yoki vasiy qo'shish" : 'Kontaktni tahrirlash'} onClose={onClose}>
      {target && <GuardianForm target={target} studentId={studentId} isFirst={isFirst} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  );
}

function GuardianForm({
  target,
  studentId,
  isFirst,
  onClose,
  onSaved,
}: {
  target: Guardian | 'new';
  studentId: string;
  isFirst: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const g = target === 'new' ? null : target;
  const [v, setV] = useState({
    fullName: g?.fullName ?? '',
    relation: g?.relation ?? 'MOTHER',
    phone: g?.phone ?? '',
    phone2: g?.phone2 ?? '',
    workplace: g?.workplace ?? '',
    notes: g?.notes ?? '',
    isPrimary: g?.isPrimary ?? isFirst,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setV((p) => ({ ...p, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    const body = {
      fullName: v.fullName,
      relation: v.relation,
      phone: v.phone,
      phone2: v.phone2 || null,
      workplace: v.workplace || null,
      notes: v.notes || null,
      isPrimary: v.isPrimary,
    };
    const r = g
      ? await sendJson(`/api/students/${studentId}/guardians/${g.id}`, 'PATCH', body)
      : await sendJson(`/api/students/${studentId}/guardians`, 'POST', body);
    setSaving(false);
    if (!r.ok) return setError(r.error);
    onSaved();
    onClose();
  }

  const label = 'block text-xs font-medium text-fg-2 mb-1';
  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="gu-name" className={label}>
            Ism <span className="text-danger-ink">*</span>
          </label>
          <Input id="gu-name" value={v.fullName} required maxLength={120} onChange={set('fullName')} />
        </div>
        <div>
          <label htmlFor="gu-rel" className={label}>
            Qarindoshlik
          </label>
          <Select id="gu-rel" value={v.relation} onChange={set('relation')}>
            {GUARDIAN_RELATIONS.map((r) => (
              <option key={r} value={r}>
                {GUARDIAN_RELATION_LABELS[r]}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor="gu-phone" className={label}>
            Telefon <span className="text-danger-ink">*</span>
          </label>
          <Input id="gu-phone" type="tel" value={v.phone} required onChange={set('phone')} />
        </div>
        <div>
          <label htmlFor="gu-phone2" className={label}>
            Qo&apos;shimcha telefon
          </label>
          <Input id="gu-phone2" type="tel" value={v.phone2} onChange={set('phone2')} />
        </div>
        <div>
          <label htmlFor="gu-work" className={label}>
            Ish joyi
          </label>
          <Input id="gu-work" value={v.workplace} maxLength={120} onChange={set('workplace')} />
        </div>
        <div>
          <label htmlFor="gu-notes" className={label}>
            Izoh
          </label>
          <Input id="gu-notes" value={v.notes} maxLength={300} onChange={set('notes')} />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm text-fg-2 cursor-pointer">
        <input type="checkbox" checked={v.isPrimary} onChange={(e) => setV((p) => ({ ...p, isPrimary: e.target.checked }))} />
        Asosiy kontakt (xabarlar birinchi shu raqamga yuboriladi)
      </label>
      <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3">
        <Button variant="secondary" onClick={onClose}>
          Bekor qilish
        </Button>
        <Button type="submit" loading={saving}>
          Saqlash
        </Button>
      </div>
    </form>
  );
}
