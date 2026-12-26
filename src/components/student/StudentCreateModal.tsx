'use client';

import { MIN_PASSWORD_LEN, PASSWORD_HINT } from '@/lib/password-policy';
/**
 * Yangi o'quvchi qo'shish: asosiy ma'lumotlar, ixtiyoriy profil maydonlari, birinchi ota-ona kontakti va
 * markaz qo'shimcha maydonlari. Parolni tizim o'zi yaratishi mumkin: u faqat yaratilgandan keyin bir marta
 * ko'rsatiladi va kirish kartasi sifatida chop etiladi (bazada faqat xesh saqlanadi).
 * Server: mavjud `POST /api/users` (rol STUDENT) — ikkinchi yaratish yo'li yo'q.
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Printer } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button, { buttonClass } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Field';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import {
  GENDERS,
  GENDER_LABELS,
  GUARDIAN_RELATIONS,
  GUARDIAN_RELATION_LABELS,
  SHIFTS,
  SHIFT_LABELS,
} from '@/lib/student-profile';
import { printHtml } from '@/lib/print-html';
import { LOGIN_CARD_SIZE, buildLoginCardHtml } from '@/lib/student-print';
import { localDateString } from '@/lib/dates';
import { CustomFieldInputs, ErrorBox } from './parts';
import type { BranchOption, FieldDef } from './types';

interface Created {
  id: string;
  fullName: string;
  studentCode: string | null;
  phone: string | null;
  email: string | null;
  password: string | null;
}

interface FormState {
  fullName: string;
  phone: string;
  email: string;
  branchId: string;
  studentStatus: 'ACTIVE' | 'TRIAL';
  birthDate: string;
  gender: string;
  gradeLevel: string;
  shift: string;
  school: string;
  phone2: string;
  address: string;
  registeredOn: string;
  tags: string;
  guardianName: string;
  guardianRelation: string;
  guardianPhone: string;
  autoPassword: boolean;
  password: string;
}

const emptyForm = (branchId: string): FormState => ({
  fullName: '',
  phone: '',
  email: '',
  branchId,
  studentStatus: 'ACTIVE',
  birthDate: '',
  gender: '',
  gradeLevel: '',
  shift: '',
  school: '',
  phone2: '',
  address: '',
  registeredOn: '',
  tags: '',
  guardianName: '',
  guardianRelation: 'MOTHER',
  guardianPhone: '',
  autoPassword: true,
  password: '',
});

export default function StudentCreateModal({
  open,
  branches,
  centerName,
  onClose,
  onCreated,
}: {
  open: boolean;
  branches: BranchOption[];
  /** Kirish kartasida markaz nomi */
  centerName: string;
  onClose: () => void;
  /** O'quvchi yaratilgach (ro'yxatni yangilash uchun) */
  onCreated: () => void;
}) {
  return (
    <Modal open={open} title="Yangi o'quvchi" size="lg" onClose={onClose}>
      {open && <CreateBody branches={branches} centerName={centerName} onClose={onClose} onCreated={onCreated} />}
    </Modal>
  );
}

function CreateBody({
  branches,
  centerName,
  onClose,
  onCreated,
}: {
  branches: BranchOption[];
  centerName: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [form, setForm] = useState<FormState>(() => emptyForm(branches[0]?.id ?? ''));
  const [defs, setDefs] = useState<FieldDef[]>([]);
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const [printError, setPrintError] = useState('');

  useEffect(() => {
    let ignore = false;
    fetchJson<{ fields?: FieldDef[] }>('/api/custom-fields').then(({ ok, data }) => {
      if (!ignore && ok) setDefs(data.fields ?? []);
    });
    return () => {
      ignore = true;
    };
  }, []);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    const customFields: Record<string, string> = {};
    for (const d of defs) {
      const v = (custom[d.key] ?? '').trim();
      if (v) customFields[d.key] = v;
    }
    const tags = form.tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const body: Record<string, unknown> = {
      role: 'STUDENT',
      fullName: form.fullName,
      phone: form.phone || null,
      email: form.email || null,
      branchId: form.branchId || null,
      studentStatus: form.studentStatus,
      tags,
      ...(form.birthDate ? { birthDate: form.birthDate } : {}),
      ...(form.gender ? { gender: form.gender } : {}),
      ...(form.gradeLevel ? { gradeLevel: form.gradeLevel } : {}),
      ...(form.shift ? { shift: form.shift } : {}),
      ...(form.school ? { school: form.school } : {}),
      ...(form.phone2 ? { phone2: form.phone2 } : {}),
      ...(form.address ? { address: form.address } : {}),
      ...(form.registeredOn ? { registeredOn: form.registeredOn } : {}),
      ...(Object.keys(customFields).length > 0 ? { customFields } : {}),
      ...(form.guardianName || form.guardianPhone
        ? {
            guardians: [
              {
                fullName: form.guardianName,
                relation: form.guardianRelation,
                phone: form.guardianPhone,
                isPrimary: true,
              },
            ],
          }
        : {}),
      ...(form.autoPassword ? { generatePassword: true } : { password: form.password }),
    };
    const { ok, data, error: err } = await sendJson<{
      user: { id: string; fullName: string; phone: string | null; email: string | null; studentCode: string | null };
      initialPassword?: string;
    }>('/api/users', 'POST', body);
    setSaving(false);
    if (!ok) {
      setError(err);
      return;
    }
    onCreated();
    setCreated({
      id: data.user.id,
      fullName: data.user.fullName,
      studentCode: data.user.studentCode,
      phone: data.user.phone,
      email: data.user.email,
      password: data.initialPassword ?? null,
    });
  }

  async function printCard(c: Created) {
    setPrintError('');
    try {
      await printHtml(
        buildLoginCardHtml({
          centerName,
          fullName: c.fullName,
          studentCode: c.studentCode,
          phone: c.phone,
          email: c.email,
          password: c.password,
          loginUrl: `${window.location.origin}/login`,
        }),
        LOGIN_CARD_SIZE
      );
    } catch {
      setPrintError("Chop etib bo'lmadi");
    }
  }

  if (created) {
    return (
      <div className="space-y-4">
        <div className="p-4 rounded-xl bg-success-soft border border-success-line text-sm text-success-ink">
          <b>{created.fullName}</b> qo&apos;shildi.
          {created.studentCode && <> O&apos;quvchi ID: <b className="font-mono">{created.studentCode}</b>.</>}
        </div>
        {created.password && (
          <div className="p-4 rounded-xl border border-border bg-surface-2 space-y-1 text-sm">
            <p className="text-xs font-medium text-muted">Kirish ma&apos;lumotlari (faqat hozir ko&apos;rinadi)</p>
            <p>
              Login: <b className="font-mono">{created.phone || created.email}</b>
            </p>
            <p>
              Parol: <b className="font-mono select-all">{created.password}</b>
            </p>
            <p className="text-xs text-muted">
              Parol bazada saqlanmaydi: kartani hozir chop eting yoki yozib oling. Keyinroq faqat yangi parol berish mumkin.
            </p>
          </div>
        )}
        {printError && <ErrorBox>{printError}</ErrorBox>}
        <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3">
          <Button type="button" variant="secondary" onClick={onClose}>
            Yopish
          </Button>
          {created.password && (
            <Button type="button" variant="secondary" icon={<Printer className="w-4 h-4" />} onClick={() => printCard(created)}>
              Kirish kartasini chop etish
            </Button>
          )}
          <Link href={`/dashboard/students/${created.id}`} className={buttonClass('primary')}>
            Profilni ochish
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {error && <ErrorBox>{error}</ErrorBox>}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Ism va familiya" required className="sm:col-span-2">
          {(id) => (
            <Input id={id} value={form.fullName} required maxLength={120} placeholder="Karimov Sardor" onChange={(e) => set('fullName', e.target.value)} />
          )}
        </Field>
        <Field label="Telefon raqam" hint="Kirish uchun login (telefon yoki email kerak)">
          {(id) => <Input id={id} type="tel" value={form.phone} placeholder="+998901234567" onChange={(e) => set('phone', e.target.value)} />}
        </Field>
        <Field label="Email (ixtiyoriy)">
          {(id) => <Input id={id} type="email" value={form.email} placeholder="oquvchi@mail.uz" onChange={(e) => set('email', e.target.value)} />}
        </Field>
        <Field label="Filial">
          {(id) => (
            <Select id={id} value={form.branchId} onChange={(e) => set('branchId', e.target.value)}>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Boshlang'ich holat">
          {(id) => (
            <Select id={id} value={form.studentStatus} onChange={(e) => set('studentStatus', e.target.value as 'ACTIVE' | 'TRIAL')}>
              <option value="ACTIVE">O&apos;qiyapti</option>
              <option value="TRIAL">Sinov davrida</option>
            </Select>
          )}
        </Field>
      </div>

      {defs.length > 0 && (
        <fieldset className="space-y-3">
          <legend className="text-xs font-semibold text-muted uppercase tracking-wide mb-2">Qo&apos;shimcha maydonlar</legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <CustomFieldInputs
              defs={defs}
              values={custom}
              idPrefix="new-cf"
              onChange={(key, value) => setCustom((c) => ({ ...c, [key]: value }))}
            />
          </div>
        </fieldset>
      )}

      <details className="rounded-xl border border-border-subtle group">
        <summary className="px-4 py-2.5 text-sm font-medium text-fg-2 cursor-pointer select-none">Qo&apos;shimcha ma&apos;lumotlar</summary>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 pt-2">
          <Field label="Tug'ilgan sana">
            {(id) => <Input id={id} type="date" max={localDateString()} value={form.birthDate} onChange={(e) => set('birthDate', e.target.value)} />}
          </Field>
          <Field label="Jins">
            {(id) => (
              <Select id={id} value={form.gender} onChange={(e) => set('gender', e.target.value)}>
                <option value="">— Tanlanmagan —</option>
                {GENDERS.map((g) => (
                  <option key={g} value={g}>
                    {GENDER_LABELS[g]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Sinf">
            {(id) => <Input id={id} value={form.gradeLevel} maxLength={40} placeholder="Masalan: 7-sinf" onChange={(e) => set('gradeLevel', e.target.value)} />}
          </Field>
          <Field label="Smena">
            {(id) => (
              <Select id={id} value={form.shift} onChange={(e) => set('shift', e.target.value)}>
                <option value="">— Tanlanmagan —</option>
                {SHIFTS.map((s) => (
                  <option key={s} value={s}>
                    {SHIFT_LABELS[s]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Maktab">
            {(id) => <Input id={id} value={form.school} maxLength={120} onChange={(e) => set('school', e.target.value)} />}
          </Field>
          <Field label="Qo'shimcha telefon">
            {(id) => <Input id={id} type="tel" value={form.phone2} placeholder="+998901234567" onChange={(e) => set('phone2', e.target.value)} />}
          </Field>
          <Field label="Manzil" className="sm:col-span-2">
            {(id) => <Input id={id} value={form.address} maxLength={200} onChange={(e) => set('address', e.target.value)} />}
          </Field>
          <Field label="Ro'yxatdan o'tgan sana" hint="Bo'sh bo'lsa, bugungi sana hisoblanadi">
            {(id) => <Input id={id} type="date" max={localDateString()} value={form.registeredOn} onChange={(e) => set('registeredOn', e.target.value)} />}
          </Field>
          <Field label="Teglar" hint="Vergul bilan ajrating: masalan, IELTS, aka-uka">
            {(id) => <Input id={id} value={form.tags} onChange={(e) => set('tags', e.target.value)} />}
          </Field>
        </div>
      </details>

      <details className="rounded-xl border border-border-subtle">
        <summary className="px-4 py-2.5 text-sm font-medium text-fg-2 cursor-pointer select-none">Ota-ona yoki vasiy</summary>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 pt-2">
          <Field label="Ism va familiya">
            {(id) => <Input id={id} value={form.guardianName} onChange={(e) => set('guardianName', e.target.value)} />}
          </Field>
          <Field label="Kim bo'ladi">
            {(id) => (
              <Select id={id} value={form.guardianRelation} onChange={(e) => set('guardianRelation', e.target.value)}>
                {GUARDIAN_RELATIONS.map((r) => (
                  <option key={r} value={r}>
                    {GUARDIAN_RELATION_LABELS[r]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Telefon">
            {(id) => <Input id={id} type="tel" value={form.guardianPhone} placeholder="+998901234567" onChange={(e) => set('guardianPhone', e.target.value)} />}
          </Field>
        </div>
      </details>

      <fieldset className="space-y-3">
        <legend className="text-xs font-semibold text-muted uppercase tracking-wide mb-2">Kirish paroli</legend>
        <label className="flex items-start gap-2.5 text-sm text-fg-2 cursor-pointer">
          <input type="radio" name="pw-mode" className="mt-1" checked={form.autoPassword} onChange={() => set('autoPassword', true)} />
          <span>
            Tizim parol yaratsin <span className="text-muted">(tavsiya: yaratilgach kirish kartasini chop etish mumkin)</span>
          </span>
        </label>
        <label className="flex items-start gap-2.5 text-sm text-fg-2 cursor-pointer">
          <input type="radio" name="pw-mode" className="mt-1" checked={!form.autoPassword} onChange={() => set('autoPassword', false)} />
          <span>Parolni o&apos;zim kiritaman</span>
        </label>
        {!form.autoPassword && (
          <Field label="Parol" required hint={PASSWORD_HINT}>
            {(id) => (
              <Input id={id} type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LEN} required value={form.password} onChange={(e) => set('password', e.target.value)} />
            )}
          </Field>
        )}
      </fieldset>

      <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3 pt-1">
        <Button type="button" variant="secondary" onClick={onClose}>
          Bekor qilish
        </Button>
        <Button type="submit" loading={saving} className="px-5">
          O&apos;quvchini qo&apos;shish
        </Button>
      </div>
    </form>
  );
}
