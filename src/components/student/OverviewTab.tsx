'use client';

/**
 * Profilning "Umumiy" bo'limi: shaxsiy ma'lumotlar, qo'shimcha maydonlar, o'quv holati va hisob faolligi
 * (ular bir-biridan mustaqil), ota-ona kontaktlari, surat va qisqa ko'rsatkichlar.
 */
import { useRef, useState } from 'react';
import { Camera, Pencil, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { Badge, StatusPill } from '@/components/ui/Badge';
import { sendJson } from '@/lib/fetch-json';
import { displayCustomValue } from '@/lib/custom-fields';
import { GENDER_LABELS, SHIFT_LABELS, STUDENT_STATUS_LABELS, type Gender, type Shift } from '@/lib/student-profile';
import { MAX_PHOTO_BYTES } from '@/lib/student-photo';
import GuardiansCard from './GuardiansCard';
import ProfileEditDialog from './ProfileEditDialog';
import { Avatar, Card, ErrorBox, InfoRow, fmtDate, fmtIsoDate, fmtMoney } from './parts';
import { STATUS_TONE, type Profile } from './types';

export default function OverviewTab({
  profile,
  onChanged,
  onOpenTab,
}: {
  profile: Profile;
  onChanged: () => void;
  onOpenTab: (tab: 'groups' | 'notes' | 'documents' | 'payments') => void;
}) {
  const { student: s, perms, counts } = profile;
  const [editOpen, setEditOpen] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [accountConfirm, setAccountConfirm] = useState(false);
  const [accountError, setAccountError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  async function uploadPhoto(file: File) {
    setPhotoError('');
    if (file.size > MAX_PHOTO_BYTES) return setPhotoError('Surat hajmi 2 MB dan oshmasin');
    setPhotoBusy(true);
    const form = new FormData();
    form.append('file', file);
    try {
      const res = await fetch(`/api/students/${s.id}/photo`, { method: 'POST', body: form });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) setPhotoError(data.error || "Suratni yuklab bo'lmadi");
      else onChanged();
    } catch {
      setPhotoError('Server bilan aloqa uzildi');
    } finally {
      setPhotoBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  const activeDefs = profile.fieldDefs.filter((d) => d.isActive || s.customFields[d.key] !== undefined);
  const customRows = activeDefs
    .map((d) => ({ d, text: displayCustomValue(d, s.customFields[d.key]) }))
    .filter((r) => r.text !== '');

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
      <div className="xl:col-span-2 space-y-4">
        <Card
          title="Shaxsiy ma'lumotlar"
          action={
            perms.edit ? (
              <Button size="sm" variant="secondary" icon={<Pencil className="w-4 h-4" />} onClick={() => setEditOpen(true)}>
                Tahrirlash
              </Button>
            ) : undefined
          }
        >
          <div className="p-5 flex flex-col sm:flex-row gap-5">
            <div className="flex flex-col items-center gap-2 shrink-0">
              <Avatar name={s.fullName} url={s.photoUrl} size="lg" />
              {perms.edit && (
                <div className="flex items-center gap-1">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    aria-label="Surat tanlash"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void uploadPhoto(f);
                    }}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={photoBusy}
                    icon={<Camera className="w-4 h-4" />}
                    onClick={() => fileRef.current?.click()}
                  >
                    {s.photoUrl ? "O'zgartirish" : 'Surat'}
                  </Button>
                  {s.photoUrl && (
                    <button
                      type="button"
                      aria-label="Suratni o'chirish"
                      title="Suratni o'chirish"
                      onClick={() => setRemovePhoto(true)}
                      className="p-2 rounded-lg text-muted hover:text-danger-ink hover:bg-danger-soft transition cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}
              {photoError && <p role="alert" className="text-xs text-danger-ink max-w-[10rem] text-center">{photoError}</p>}
            </div>
            <dl className="flex-1 min-w-0">
              <InfoRow label="O'quvchi ID">
                {s.studentCode ? <span className="font-mono font-semibold">{s.studentCode}</span> : '—'}
              </InfoRow>
              <InfoRow label="Telefon (login)">{s.phone || '—'}</InfoRow>
              <InfoRow label="Qo'shimcha telefon">{s.phone2 || '—'}</InfoRow>
              <InfoRow label="Email">{s.email || '—'}</InfoRow>
              <InfoRow label="Tug'ilgan sana">
                {s.birthDate ? `${fmtDate(s.birthDate)}${s.age !== null ? ` (${s.age} yosh)` : ''}` : '—'}
              </InfoRow>
              <InfoRow label="Jins">{s.gender ? (GENDER_LABELS[s.gender as Gender] ?? s.gender) : '—'}</InfoRow>
              <InfoRow label="Manzil">{s.address || '—'}</InfoRow>
              <InfoRow label="Maktab">{s.school || '—'}</InfoRow>
              <InfoRow label="Sinf">{s.gradeLevel || '—'}</InfoRow>
              <InfoRow label="Smena">{s.shift ? (SHIFT_LABELS[s.shift as Shift] ?? s.shift) : '—'}</InfoRow>
              <InfoRow label="Filial">{s.branch?.name ?? '—'}</InfoRow>
              <InfoRow label="Ro'yxatdan o'tgan">{fmtDate(s.registeredOnShown)}</InfoRow>
              <InfoRow label="Teglar">
                {s.tags.length > 0 ? (
                  <span className="flex flex-wrap gap-1.5">
                    {s.tags.map((t) => (
                      <Badge key={t}>{t}</Badge>
                    ))}
                  </span>
                ) : (
                  '—'
                )}
              </InfoRow>
            </dl>
          </div>
        </Card>

        {customRows.length > 0 && (
          <Card title="Qo'shimcha maydonlar">
            <dl className="px-5 py-2">
              {customRows.map(({ d, text }) => (
                <InfoRow key={d.key} label={d.label}>
                  {text}
                  {!d.isActive && <span className="text-xs text-muted"> (maydon faol emas)</span>}
                </InfoRow>
              ))}
            </dl>
          </Card>
        )}

        <GuardiansCard
          studentId={s.id}
          guardians={profile.guardians}
          parentAccounts={profile.parentAccounts}
          canEdit={perms.edit}
          onChanged={onChanged}
        />
      </div>

      <div className="space-y-4">
        <Card title="Holat">
          <div className="p-5 space-y-4">
            <div>
              <p className="text-xs font-medium text-muted mb-1">O&apos;quv holati</p>
              <StatusPill tone={STATUS_TONE[s.status]}>{STUDENT_STATUS_LABELS[s.status]}</StatusPill>
              {s.statusChangedAt && (
                <p className="text-xs text-muted mt-1">{fmtIsoDate(s.statusChangedAt)} dan beri</p>
              )}
              {s.statusReason && <p className="text-xs text-fg-2 mt-1 break-words">Sabab: {s.statusReason}</p>}
            </div>
            <div className="pt-3 border-t border-border-subtle">
              <p className="text-xs font-medium text-muted mb-1">Hisob (tizimga kirish)</p>
              <StatusPill tone={s.isActive ? 'success' : 'danger'}>{s.isActive ? 'Faol' : 'Faol emas'}</StatusPill>
              <p className="text-xs text-muted mt-1">
                O&apos;quv holatidan mustaqil: arxivdagi o&apos;quvchi hisobi ham faol qolishi mumkin.
              </p>
              {perms.archive && (
                <Button size="sm" variant="secondary" className="mt-2" onClick={() => setAccountConfirm(true)}>
                  {s.isActive ? 'Hisobni faolsizlantirish' : 'Hisobni faollashtirish'}
                </Button>
              )}
              {accountError && <div className="mt-2"><ErrorBox>{accountError}</ErrorBox></div>}
            </div>
          </div>
        </Card>

        <Card title="Qisqacha">
          <dl className="px-5 py-2">
            <InfoRow label="Guruhlar">
              <button type="button" onClick={() => onOpenTab('groups')} className="text-primary-ink hover:underline cursor-pointer">
                {counts.groups} ta
              </button>
            </InfoRow>
            {profile.balance && (
              <InfoRow label="Balans">
                <button
                  type="button"
                  onClick={() => onOpenTab('payments')}
                  className={`font-semibold hover:underline cursor-pointer ${profile.balance.balance < 0 ? 'text-danger-ink' : 'text-success-ink'}`}
                >
                  {profile.balance.balance < 0 ? `Qarz ${fmtMoney(-profile.balance.balance)}` : fmtMoney(profile.balance.balance)} so&apos;m
                </button>
              </InfoRow>
            )}
            <InfoRow label="Hujjatlar">
              <button type="button" onClick={() => onOpenTab('documents')} className="text-primary-ink hover:underline cursor-pointer">
                {counts.documents} ta
              </button>
            </InfoRow>
            <InfoRow label="Izohlar">
              <button type="button" onClick={() => onOpenTab('notes')} className="text-primary-ink hover:underline cursor-pointer">
                {counts.notes} ta
              </button>
            </InfoRow>
            <InfoRow label="Qo'shilgan">{fmtIsoDate(s.createdAt)}</InfoRow>
          </dl>
        </Card>
      </div>

      <ProfileEditDialog open={editOpen} profile={profile} onClose={() => setEditOpen(false)} onSaved={onChanged} />
      <ConfirmDialog
        open={removePhoto}
        title="Suratni o'chirish"
        message="O'quvchining surati o'chiriladi."
        onClose={() => setRemovePhoto(false)}
        onConfirm={async () => {
          const r = await sendJson(`/api/students/${s.id}/photo`, 'DELETE');
          if (!r.ok) return r.error;
          onChanged();
        }}
      />
      <ConfirmDialog
        open={accountConfirm}
        danger={s.isActive}
        title={s.isActive ? 'Hisobni faolsizlantirish' : 'Hisobni faollashtirish'}
        confirmLabel={s.isActive ? 'Faolsizlantirish' : 'Faollashtirish'}
        message={
          s.isActive
            ? "O'quvchi tizimga kira olmaydi. O'quv holati, guruhlar va hisoblar o'zgarmaydi."
            : "O'quvchi telefon yoki email va paroli bilan yana kira oladi."
        }
        onClose={() => setAccountConfirm(false)}
        onConfirm={async () => {
          setAccountError('');
          const r = await sendJson('/api/users', 'PATCH', { id: s.id, isActive: !s.isActive });
          if (!r.ok) return r.error;
          onChanged();
        }}
      />
    </div>
  );
}
