'use client';

/**
 * Markaz uchun o'quvchining qo'shimcha maydonlarini boshqarish (faqat `settings edit` huquqi): ro'yxat,
 * yangi maydon, nom/variant/majburiylikni tahrirlash va faolsizlantirish. Maydon hech qachon o'chirilmaydi
 * va turi o'zgarmaydi: o'quvchilarda saqlangan eski qiymatlar yo'qolmasin.
 * Server: `/api/custom-fields` va `/api/custom-fields/[id]`.
 */
import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import FormModal, { type FormValues } from '@/components/ui/FormModal';
import { Badge } from '@/components/ui/Badge';
import EmptyState from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/RowActions';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import { CUSTOM_FIELD_TYPES, CUSTOM_FIELD_TYPE_LABELS, MAX_CUSTOM_FIELDS } from '@/lib/custom-fields';
import { ErrorBox } from './parts';
import type { FieldDef } from './types';

const TYPE_OPTIONS = CUSTOM_FIELD_TYPES.map((t) => ({ value: t, label: CUSTOM_FIELD_TYPE_LABELS[t] }));

export default function CustomFieldsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} title="Qo'shimcha maydonlar" size="lg" onClose={onClose}>
      {open && <Body onClose={onClose} />}
    </Modal>
  );
}

function Body({ onClose }: { onClose: () => void }) {
  const [fields, setFields] = useState<FieldDef[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<FieldDef | null>(null);
  const [toggleError, setToggleError] = useState('');

  const load = useCallback(async () => {
    const { ok, data } = await fetchJson<{ fields?: FieldDef[] }>('/api/custom-fields?all=1');
    setFailed(!ok);
    if (ok) setFields(data.fields ?? []);
  }, []);

  useEffect(() => {
    let ignore = false;
    fetchJson<{ fields?: FieldDef[] }>('/api/custom-fields?all=1').then(({ ok, data }) => {
      if (ignore) return;
      setFailed(!ok);
      if (ok) setFields(data.fields ?? []);
    });
    return () => {
      ignore = true;
    };
  }, []);

  async function toggle(f: FieldDef) {
    setToggleError('');
    const { ok, error } = await sendJson(`/api/custom-fields/${f.id}`, 'PATCH', { isActive: !f.isActive });
    if (!ok) setToggleError(error);
    else await load();
  }

  async function create(v: FormValues) {
    const { ok, error } = await sendJson('/api/custom-fields', 'POST', {
      label: v.label,
      type: v.type,
      options: v.options,
      required: v.required === 'true',
    });
    if (!ok) return error;
    setAdding(false);
    await load();
  }

  async function save(v: FormValues) {
    if (!editing) return;
    const { ok, error } = await sendJson(`/api/custom-fields/${editing.id}`, 'PATCH', {
      label: v.label,
      ...(editing.type === 'SELECT' ? { options: v.options } : {}),
      required: v.required === 'true',
    });
    if (!ok) return error;
    setEditing(null);
    await load();
  }

  const total = fields?.length ?? 0;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Bu maydonlar har bir o&apos;quvchi profilida va yangi o&apos;quvchi formasida chiqadi. Maydon o&apos;chirilmaydi: faolsizlantirilsa,
        eski qiymatlar saqlanib qoladi.
      </p>
      {failed && <ErrorBox>Maydonlarni yuklab bo&apos;lmadi.</ErrorBox>}
      {toggleError && <ErrorBox>{toggleError}</ErrorBox>}

      {fields && fields.length === 0 ? (
        <EmptyState compact title="Hozircha qo'shimcha maydon yo'q" description="Masalan: «Qiziqishlari», «Qayerdan eshitgan», «Pasport seriyasi»." />
      ) : (
        <ul className="divide-y divide-border-subtle border border-border rounded-xl">
          {fields?.map((f) => (
            <li key={f.id} className={`flex items-center justify-between gap-3 px-4 py-3 ${f.isActive ? '' : 'opacity-60'}`}>
              <div className="min-w-0">
                <p className="text-sm font-medium text-fg">{f.label}</p>
                <div className="flex flex-wrap items-center gap-1 mt-0.5">
                  <Badge>{CUSTOM_FIELD_TYPE_LABELS[f.type]}</Badge>
                  {f.required && <Badge tone="warning">Majburiy</Badge>}
                  {!f.isActive && <Badge tone="neutral">Faol emas</Badge>}
                  {f.type === 'SELECT' && <span className="text-xs text-muted truncate">{f.options.join(', ')}</span>}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <IconButton label="Tahrirlash" onClick={() => setEditing(f)}>
                  <Pencil className="w-4 h-4" />
                </IconButton>
                <Button size="sm" variant="secondary" onClick={() => toggle(f)}>
                  {f.isActive ? 'Faolsizlantirish' : 'Faollashtirish'}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col-reverse sm:flex-row justify-between gap-2">
        <Button variant="secondary" onClick={onClose}>
          Yopish
        </Button>
        <Button icon={<Plus className="w-4 h-4" />} disabled={total >= MAX_CUSTOM_FIELDS} onClick={() => setAdding(true)}>
          Yangi maydon {total >= MAX_CUSTOM_FIELDS ? `(${MAX_CUSTOM_FIELDS} ta chegara)` : ''}
        </Button>
      </div>

      <FormModal
        open={adding}
        title="Yangi maydon"
        submitLabel="Yaratish"
        onClose={() => setAdding(false)}
        onSubmit={create}
        initial={{ label: '', type: 'TEXT', options: '', required: 'false' }}
        fields={[
          { name: 'label', label: 'Maydon nomi', required: true, full: true, placeholder: 'Masalan: Qiziqishlari' },
          { name: 'type', label: 'Turi', type: 'select', options: TYPE_OPTIONS, hint: "Keyin o'zgartirib bo'lmaydi" },
          {
            name: 'required',
            label: 'Majburiymi?',
            type: 'select',
            options: [
              { value: 'false', label: "Yo'q" },
              { value: 'true', label: "Ha, yangi o'quvchida to'ldirilishi shart" },
            ],
          },
          {
            name: 'options',
            label: 'Variantlar',
            type: 'textarea',
            showIf: (v) => v.type === 'SELECT',
            hint: "Har bir variantni yangi qatordan yozing (kamida 2 ta)",
          },
        ]}
      />

      <FormModal
        open={!!editing}
        title="Maydonni tahrirlash"
        onClose={() => setEditing(null)}
        onSubmit={save}
        initial={{
          label: editing?.label ?? '',
          options: editing?.options.join('\n') ?? '',
          required: editing?.required ? 'true' : 'false',
        }}
        fields={[
          { name: 'label', label: 'Maydon nomi', required: true, full: true },
          {
            name: 'required',
            label: 'Majburiymi?',
            type: 'select',
            options: [
              { value: 'false', label: "Yo'q" },
              { value: 'true', label: 'Ha' },
            ],
            hint: "Faqat yangi o'quvchi qo'shishda tekshiriladi",
          },
          {
            name: 'options',
            label: 'Variantlar',
            type: 'textarea',
            showIf: () => editing?.type === 'SELECT',
            hint: "Har bir variantni yangi qatordan yozing. Olib tashlangan variant eski o'quvchilarda saqlanib qoladi",
          },
        ]}
      />
    </div>
  );
}
