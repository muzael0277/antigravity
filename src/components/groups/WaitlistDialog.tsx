'use client';

import { useEffect, useState } from 'react';
import { Trash2, UserPlus } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Field';
import { fetchJson, sendJson } from '@/lib/fetch-json';

interface Entry {
  id: string;
  note: string | null;
  createdAt: string;
  student: { id: string; fullName: string; phone: string | null };
}

export interface WaitlistGroup {
  id: string;
  name: string;
  memberCount: number;
  capacity: number | null;
  memberIds: string[];
}

/**
 * Kutish ro'yxati: guruh to'lgan bo'lsa o'quvchilar navbatga qo'yiladi; joy bo'shagach guruhga qo'shiladi
 * (qo'shilganda navbatdan avtomatik chiqadi).
 */
export default function WaitlistDialog({
  group,
  students,
  canManage,
  onClose,
  onChanged,
}: {
  group: WaitlistGroup | null;
  students: { id: string; fullName?: string }[];
  canManage: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  return (
    <Modal open={!!group} title={group ? `Kutish ro'yxati — ${group.name}` : ''} onClose={onClose}>
      {group && <Body key={group.id} group={group} students={students} canManage={canManage} onChanged={onChanged} />}
    </Modal>
  );
}

function Body({
  group,
  students,
  canManage,
  onChanged,
}: {
  group: WaitlistGroup;
  students: { id: string; fullName?: string }[];
  canManage: boolean;
  onChanged: () => void;
}) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState('');
  const [studentId, setStudentId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let ignore = false;
    fetchJson<{ entries?: Entry[]; error?: string }>(`/api/groups/${group.id}/waitlist`).then((r) => {
      if (ignore) return;
      if (r.ok) setEntries(r.data.entries ?? []);
      else setError(r.data.error || "Ro'yxatni yuklab bo'lmadi");
    });
    return () => {
      ignore = true;
    };
  }, [group.id, reloadKey]);

  async function run(fn: () => Promise<{ ok: boolean; error: string }>, changedGroup = false) {
    setError('');
    setBusy(true);
    const r = await fn();
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setReloadKey((k) => k + 1);
    if (changedGroup) onChanged();
  }

  const taken = new Set([...(entries ?? []).map((e) => e.student.id), ...group.memberIds]);
  const full = group.capacity !== null && group.memberCount >= group.capacity;

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
          {error}
        </div>
      )}
      <p className="text-xs text-muted">
        Guruh bandligi: {group.memberCount}
        {group.capacity !== null ? ` / ${group.capacity}` : ''} {full ? "— to'lgan" : ''}
      </p>

      {entries === null ? (
        <p className="text-sm text-muted">Yuklanmoqda…</p>
      ) : entries.length === 0 ? (
        <p className="text-sm text-muted">Kutish ro&apos;yxati bo&apos;sh.</p>
      ) : (
        <ol className="space-y-1.5">
          {entries.map((e, i) => (
            <li key={e.id} className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm">
              <div className="min-w-0">
                <p className="font-medium text-fg truncate">
                  {i + 1}. {e.student.fullName}
                </p>
                <p className="text-xs text-muted truncate">
                  {e.student.phone ?? '—'}
                  {e.note ? ` • ${e.note}` : ''}
                </p>
              </div>
              {canManage && (
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    size="sm"
                    variant="soft"
                    icon={<UserPlus className="w-3.5 h-3.5" />}
                    disabled={busy || full}
                    title={full ? "Avval guruhda joy bo'shating" : "Guruhga qo'shish"}
                    onClick={() =>
                      run(
                        () => sendJson(`/api/groups/${group.id}/students`, 'POST', { studentId: e.student.id }),
                        true
                      )
                    }
                  >
                    Guruhga
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Navbatdan chiqarish"
                    disabled={busy}
                    onClick={() =>
                      run(() => sendJson(`/api/groups/${group.id}/waitlist?studentId=${e.student.id}`, 'DELETE'))
                    }
                  >
                    <Trash2 className="w-4 h-4 text-danger-ink" />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}

      {canManage && (
        <div className="space-y-3 border-t border-border-subtle pt-3">
          <Field label="Navbatga qo'shish">
            {(id) => (
              <Select id={id} value={studentId} onChange={(e) => setStudentId(e.target.value)}>
                <option value="">O&apos;quvchini tanlang…</option>
                {students
                  .filter((s) => !taken.has(s.id))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
          <Field label="Izoh (ixtiyoriy)">
            {(id) => (
              <Input id={id} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Masalan: dushanbaga qulay" />
            )}
          </Field>
          <Button
            disabled={!studentId || busy}
            loading={busy}
            onClick={() =>
              run(async () => {
                const r = await sendJson(`/api/groups/${group.id}/waitlist`, 'POST', { studentId, note: note || undefined });
                if (r.ok) {
                  setStudentId('');
                  setNote('');
                }
                return r;
              })
            }
          >
            Navbatga qo&apos;shish
          </Button>
        </div>
      )}
    </div>
  );
}
