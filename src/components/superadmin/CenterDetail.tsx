'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Field';
import { dateOnly, dateTime, STATUS_LABEL, STATUS_TONE, type CenterRow, type PlatformLogRow } from './types';

interface UserRow {
  id: string;
  fullName: string;
  role: string;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  lastSeenAt: string | null;
  platformAdmin: boolean;
  branch: { name: string } | null;
}

const ROLE_LABEL: Record<string, string> = {
  ADMIN: 'Bosh admin',
  MANAGER: 'Menejer',
  RECEPTION: 'Qabulxona',
  MARKETER: 'Marketolog',
  ACCOUNTANT: 'Buxgalter',
  TEACHER: "O'qituvchi",
  STUDENT: "O'quvchi",
  PARENT: 'Ota-ona',
};

/** Bitta markazni boshqarish: holat, tarif, foydalanuvchilar, tarix */
export default function CenterDetail({
  center,
  onClose,
  onChanged,
}: {
  center: CenterRow;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [logs, setLogs] = useState<PlatformLogRow[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [plan, setPlan] = useState('STANDARD');
  const [months, setMonths] = useState('1');
  const [confirmSlug, setConfirmSlug] = useState('');
  const [userQ, setUserQ] = useState('');

  const load = useCallback(() => {
    fetchJson<{ users: UserRow[]; logs: PlatformLogRow[]; error?: string }>(`/api/platform/centers/${center.id}`).then(
      ({ ok, data }) => {
        if (!ok) return setError(data.error || "Ma'lumotni olib bo'lmadi");
        setUsers(data.users);
        setLogs(data.logs);
      }
    );
  }, [center.id]);
  useEffect(load, [load]);

  async function act(action: string, extra: Record<string, unknown> = {}, ask?: string) {
    if (ask && !window.confirm(ask)) return;
    setBusy(action);
    const r = await sendJson(`/api/platform/centers/${center.id}`, 'PATCH', { action, reason, ...extra });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setError('');
    onChanged();
    load();
  }

  async function purge() {
    if (!window.confirm(`«${center.name}» va uning BARCHA ma'lumotlari butunlay o'chiriladi. Qaytarib bo'lmaydi. Davom etasizmi?`)) return;
    setBusy('purge');
    const r = await sendJson(`/api/platform/centers/${center.id}`, 'DELETE', { confirm: confirmSlug });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    onChanged();
    onClose();
  }

  async function toggleUser(u: UserRow) {
    const ask = u.isActive
      ? `${u.fullName} faolsizlantirilsinmi? U barcha qurilmalardan chiqariladi.`
      : `${u.fullName} qayta yoqilsinmi?`;
    if (!window.confirm(ask)) return;
    setBusy(u.id);
    const r = await sendJson(`/api/platform/users/${u.id}`, 'PATCH', { active: !u.isActive });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setError('');
    load();
  }

  const s = center.status;
  const needle = userQ.trim().toLowerCase();
  const shownUsers = (users || []).filter(
    (u) => !needle || [u.fullName, u.phone, u.email].filter(Boolean).some((v) => String(v).toLowerCase().includes(needle))
  );

  return (
    <Modal open size="lg" title={center.name} onClose={onClose}>
      <div className="space-y-5 text-sm">
        {error && (
          <p role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink">
            {error}
          </p>
        )}

        <section className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONE[s]}>{STATUS_LABEL[s]}</Badge>
            <span className="text-muted">
              {center.slug} · {center.phone || 'telefon yo‘q'} · oxirgi faollik {dateOnly(center.lastActive)} ({center.inactiveDays} kun)
            </span>
          </div>
          {center.blockedReason && <p className="text-fg-2">Sabab: {center.blockedReason}</p>}
          {center.deleteAfter && (
            <p className="text-danger-ink">Butunlay o&apos;chirish {dateOnly(center.deleteAfter)} dan keyin mumkin bo&apos;ladi.</p>
          )}
          {center.protected ? (
            <p className="text-success-ink">Bu sizning markazingiz: uni bloklab yoki o&apos;chirib bo&apos;lmaydi.</p>
          ) : (
            <>
              {(s === 'ACTIVE' || s === 'BLOCKED') && (
                <Input
                  aria-label="Sabab"
                  placeholder="Sabab (ixtiyoriy, tarixda saqlanadi)"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              )}
              <div className="flex flex-wrap gap-2">
                {s === 'ACTIVE' && (
                  <Button size="sm" variant="secondary" loading={busy === 'block'} onClick={() => act('block', {}, 'Markaz bloklansinmi? Uning foydalanuvchilari kira olmaydi, AI agent to‘xtaydi.')}>
                    Bloklash
                  </Button>
                )}
                {s === 'BLOCKED' && (
                  <Button size="sm" variant="secondary" loading={busy === 'unblock'} onClick={() => act('unblock')}>
                    Blokdan chiqarish
                  </Button>
                )}
                {(s === 'ACTIVE' || s === 'BLOCKED') && (
                  <Button
                    size="sm"
                    variant="danger"
                    loading={busy === 'scheduleDelete'}
                    onClick={() =>
                      act('scheduleDelete', {}, "Markaz o'chirishga qo'yilsinmi? Darhol bloklanadi, 30 kundan keyin butunlay o'chirish mumkin bo'ladi. Shu vaqt ichida tiklash mumkin.")
                    }
                  >
                    O&apos;chirishga qo&apos;yish
                  </Button>
                )}
                {(s === 'DELETE_PENDING' || s === 'DELETE_READY') && (
                  <Button size="sm" variant="success" loading={busy === 'restore'} onClick={() => act('restore')}>
                    Tiklash
                  </Button>
                )}
              </div>
              {s === 'DELETE_READY' && (
                <div className="p-3 rounded-xl border border-danger-line bg-danger-soft space-y-2">
                  <p className="text-danger-ink">
                    Butunlay o&apos;chirish uchun markaz kodini yozing: <b>{center.slug}</b>
                  </p>
                  <div className="flex gap-2">
                    <Input aria-label="Markaz kodi" value={confirmSlug} onChange={(e) => setConfirmSlug(e.target.value)} />
                    <Button size="sm" variant="danger" loading={busy === 'purge'} disabled={confirmSlug.trim() !== center.slug} onClick={purge}>
                      Butunlay o&apos;chirish
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold text-fg">Tarif: {center.plan}{center.planUntil ? `, ${dateOnly(center.planUntil)} gacha` : ''}</h3>
          <div className="flex flex-wrap gap-2">
            <Select aria-label="Tarif" value={plan} onChange={(e) => setPlan(e.target.value)} className="w-40">
              <option value="STANDARD">Standart</option>
              <option value="PREMIUM">Premium</option>
              <option value="FREE">Bepul</option>
            </Select>
            {plan !== 'FREE' && (
              <Select aria-label="Muddat" value={months} onChange={(e) => setMonths(e.target.value)} className="w-28">
                {[1, 3, 6, 12].map((m) => (
                  <option key={m} value={m}>
                    {m} oy
                  </option>
                ))}
              </Select>
            )}
            <Button
              size="sm"
              variant="soft"
              loading={busy === 'setPlan'}
              onClick={() =>
                act('setPlan', { plan, months: Number(months) }, plan === 'FREE' ? 'Markaz bepul tarifga o‘tkazilsinmi?' : `${plan}, ${months} oy to‘lovsiz berilsinmi?`)
              }
            >
              Tarif berish
            </Button>
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold text-fg">Foydalanuvchilar ({users?.length ?? '…'})</h3>
          {!users ? (
            <div className="flex items-center gap-2 text-muted">
              <Loader2 className="w-4 h-4 animate-spin" /> Yuklanmoqda…
            </div>
          ) : (
            <>
              {users.length > 8 && (
                <Input aria-label="Foydalanuvchi qidirish" placeholder="Ism, telefon…" value={userQ} onChange={(e) => setUserQ(e.target.value)} />
              )}
              <ul className="divide-y divide-border-subtle max-h-72 overflow-y-auto">
                {shownUsers.map((u) => (
                  <li key={u.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <span className={u.isActive ? 'text-fg-2' : 'text-muted line-through'}>
                      <b className="text-fg">{u.fullName}</b> · {ROLE_LABEL[u.role] || u.role}
                      {u.branch ? ` · ${u.branch.name}` : ''}
                      <span className="block text-xs text-muted no-underline">
                        {u.phone || u.email || '—'} · oxirgi kirish {dateTime(u.lastSeenAt)}
                      </span>
                    </span>
                    {!u.platformAdmin && (
                      <Button size="sm" variant={u.isActive ? 'secondary' : 'success'} loading={busy === u.id} onClick={() => toggleUser(u)}>
                        {u.isActive ? 'Faolsizlantirish' : 'Yoqish'}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        {logs.length > 0 && (
          <section className="space-y-1">
            <h3 className="font-semibold text-fg">Tarix</h3>
            <ul className="text-xs text-muted space-y-1">
              {logs.map((l) => (
                <li key={l.id}>
                  {dateTime(l.createdAt)} · {l.summary} · {l.actorName}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Modal>
  );
}
