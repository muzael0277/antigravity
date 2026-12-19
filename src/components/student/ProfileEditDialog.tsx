'use client';

/**
 * Profilni tahrirlash. Asosiy ma'lumotlar (ism, telefon, email, tug'ilgan sana) mavjud `/api/users` orqali,
 * profil maydonlari (jins, manzil, maktab, sinf, smena, teglar, qo'shimcha maydonlar) `/api/students/[id]` orqali
 * saqlanadi. Faqat o'zgargan maydonlar yuboriladi: yuborilmagan maydon serverda o'zgarmaydi.
 */
import { useState } from 'react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { sendJson } from '@/lib/fetch-json';
import { GENDERS, GENDER_LABELS, MAX_TAGS, MAX_TAG_LEN, SHIFTS, SHIFT_LABELS } from '@/lib/student-profile';
import { CustomFieldInputs, ErrorBox } from './parts';
import type { Profile } from './types';

export default function ProfileEditDialog({
  open,
  profile,
  onClose,
  onSaved,
}: {
  open: boolean;
  profile: Profile;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Modal open={open} title="Profilni tahrirlash" onClose={onClose} size="lg">
      {open && <Body profile={profile} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  );
}

function Body({ profile, onClose, onSaved }: { profile: Profile; onClose: () => void; onSaved: () => void }) {
  const s = profile.student;
  const defs = profile.fieldDefs.filter((d) => d.isActive);
  const initial = {
    fullName: s.fullName,
    phone: s.phone ?? '',
    email: s.email ?? '',
    birthDate: s.birthDate ?? '',
    gender: s.gender ?? '',
    phone2: s.phone2 ?? '',
    address: s.address ?? '',
    school: s.school ?? '',
    gradeLevel: s.gradeLevel ?? '',
    shift: s.shift ?? '',
    registeredOn: s.registeredOn ?? '',
    tags: s.tags.join(', '),
  };
  const initialCustom: Record<string, string> = {};
  for (const d of defs) {
    const v = s.customFields[d.key];
    initialCustom[d.key] = v === undefined ? '' : String(v);
  }
  const [v, setV] = useState(initial);
  const [custom, setCustom] = useState(initialCustom);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof initial) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setV((p) => ({ ...p, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    // Asosiy ma'lumotlar
    const core: Record<string, unknown> = {};
    if (v.fullName.trim() !== initial.fullName) core.fullName = v.fullName.trim();
    if (v.phone.trim() !== initial.phone) core.phone = v.phone.trim();
    if (v.email.trim() !== initial.email) core.email = v.email.trim();
    if (v.birthDate !== initial.birthDate) core.birthDate = v.birthDate || null;

    // Profil maydonlari
    const prof: Record<string, unknown> = {};
    for (const k of ['gender', 'phone2', 'address', 'school', 'gradeLevel', 'shift', 'registeredOn'] as const) {
      if (v[k] !== initial[k]) prof[k] = v[k].trim() || null;
    }
    const tags = v.tags
      .split(/[,\n]/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (tags.join('\u0000') !== s.tags.join('\u0000')) prof.tags = tags;
    const customChanged: Record<string, string> = {};
    for (const d of defs) if ((custom[d.key] ?? '') !== initialCustom[d.key]) customChanged[d.key] = custom[d.key] ?? '';
    if (Object.keys(customChanged).length > 0) prof.customFields = customChanged;

    if (Object.keys(core).length === 0 && Object.keys(prof).length === 0) return onClose();
    if (tags.length > MAX_TAGS) return setError(`Teglar ${MAX_TAGS} tadan oshmasin`);

    setSaving(true);
    if (Object.keys(core).length > 0) {
      const r = await sendJson('/api/users', 'PATCH', { id: s.id, ...core });
      if (!r.ok) {
        setSaving(false);
        return setError(r.error);
      }
    }
    if (Object.keys(prof).length > 0) {
      const r = await sendJson(`/api/students/${s.id}`, 'PATCH', prof);
      if (!r.ok) {
        setSaving(false);
        // Asosiy ma'lumotlar allaqachon saqlangan bo'lishi mumkin: ro'yxat yangilanadi, forma ochiq qoladi
        if (Object.keys(core).length > 0) onSaved();
        return setError(r.error);
      }
    }
    setSaving(false);
    onSaved();
    onClose();
  }

  const label = 'block text-xs font-medium text-fg-2 mb-1';
  return (
    <form onSubmit={submit} className="space-y-5">
      {error && <ErrorBox>{error}</ErrorBox>}
      <fieldset className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <legend className="sr-only">Asosiy ma&apos;lumotlar</legend>
        <div className="sm:col-span-2">
          <label htmlFor="pe-name" className={label}>
            Ism va familiya <span className="text-danger-ink">*</span>
          </label>
          <Input id="pe-name" value={v.fullName} required maxLength={120} onChange={set('fullName')} />
        </div>
        <div>
          <label htmlFor="pe-phone" className={label}>
            Telefon (kirish logini)
          </label>
          <Input id="pe-phone" type="tel" value={v.phone} placeholder="+998 90 123 45 67" onChange={set('phone')} />
        </div>
        <div>
          <label htmlFor="pe-phone2" className={label}>
            Qo&apos;shimcha telefon
          </label>
          <Input id="pe-phone2" type="tel" value={v.phone2} onChange={set('phone2')} />
        </div>
        <div>
          <label htmlFor="pe-email" className={label}>
            Email
          </label>
          <Input id="pe-email" type="email" value={v.email} onChange={set('email')} />
        </div>
        <div>
          <label htmlFor="pe-birth" className={label}>
            Tug&apos;ilgan sana
          </label>
          <Input id="pe-birth" type="date" value={v.birthDate} onChange={set('birthDate')} />
        </div>
        <div>
          <label htmlFor="pe-gender" className={label}>
            Jins
          </label>
          <Select id="pe-gender" value={v.gender} onChange={set('gender')}>
            <option value="">— Ko&apos;rsatilmagan —</option>
            {GENDERS.map((g) => (
              <option key={g} value={g}>
                {GENDER_LABELS[g]}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor="pe-reg" className={label}>
            Ro&apos;yxatdan o&apos;tgan sana
          </label>
          <Input id="pe-reg" type="date" value={v.registeredOn} onChange={set('registeredOn')} />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="pe-address" className={label}>
            Manzil
          </label>
          <Input id="pe-address" value={v.address} maxLength={200} onChange={set('address')} />
        </div>
        <div>
          <label htmlFor="pe-school" className={label}>
            Maktab
          </label>
          <Input id="pe-school" value={v.school} maxLength={120} onChange={set('school')} />
        </div>
        <div>
          <label htmlFor="pe-grade" className={label}>
            Sinf
          </label>
          <Input id="pe-grade" value={v.gradeLevel} maxLength={40} onChange={set('gradeLevel')} />
        </div>
        <div>
          <label htmlFor="pe-shift" className={label}>
            Smena
          </label>
          <Select id="pe-shift" value={v.shift} onChange={set('shift')}>
            <option value="">— Ko&apos;rsatilmagan —</option>
            {SHIFTS.map((x) => (
              <option key={x} value={x}>
                {SHIFT_LABELS[x]}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor="pe-tags" className={label}>
            Teglar
          </label>
          <Input
            id="pe-tags"
            value={v.tags}
            onChange={set('tags')}
            placeholder="vergul bilan ajrating"
            aria-describedby="pe-tags-hint"
          />
          <p id="pe-tags-hint" className="mt-1 text-xs text-muted">
            Ko&apos;pi bilan {MAX_TAGS} ta, har biri {MAX_TAG_LEN} belgigacha.
          </p>
        </div>
      </fieldset>

      {defs.length > 0 && (
        <fieldset className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-border-subtle">
          <legend className="text-xs font-bold text-fg-2 mb-2">Qo&apos;shimcha maydonlar</legend>
          <CustomFieldInputs
            defs={defs}
            values={custom}
            idPrefix="pe-cf"
            onChange={(k, val) => setCustom((p) => ({ ...p, [k]: val }))}
          />
        </fieldset>
      )}

      <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3 pt-2">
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
