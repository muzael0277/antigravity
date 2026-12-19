'use client';

/**
 * O'quvchi izohlari: qo'shish, mahkamlash, tahrirlash, o'chirish. Muallif yoki arxivlash huquqi borlar
 * boshqalarning izohini ham o'zgartira oladi (server har amalda qayta tekshiradi).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pin, PinOff, Trash2, Pencil } from 'lucide-react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import EmptyState from '@/components/ui/EmptyState';
import { Textarea } from '@/components/ui/Field';
import { Badge } from '@/components/ui/Badge';
import { IconButton } from '@/components/ui/RowActions';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import { formatDateTimeTashkent } from '@/lib/dates';
import { MAX_NOTE_LEN } from '@/lib/student-profile';
import { Card, ErrorBox, LoadingBlock } from './parts';

interface Note {
  id: string;
  authorId: string | null;
  authorName: string | null;
  text: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

interface NotesResponse {
  notes: Note[];
  me: string;
  canModerate: boolean;
}

export default function NotesTab({
  studentId,
  canEdit,
  onCountChange,
}: {
  studentId: string;
  canEdit: boolean;
  onCountChange: (n: number) => void;
}) {
  const url = `/api/students/${studentId}/notes`;
  const [state, setState] = useState<{ key: string; data: NotesResponse | null; error: string } | null>(null);
  const [version, setVersion] = useState(0);
  const key = `${studentId}:${version}`;
  const countCb = useRef(onCountChange);
  useEffect(() => {
    countCb.current = onCountChange;
  });

  useEffect(() => {
    let alive = true;
    fetchJson<NotesResponse & { error?: string }>(url).then((r) => {
      if (!alive) return;
      if (r.ok) {
        setState({ key, data: r.data, error: '' });
        countCb.current(r.data.notes.length);
      } else setState({ key, data: null, error: r.data.error || "Izohlarni yuklab bo'lmadi" });
    });
    return () => {
      alive = false;
    };
  }, [url, key]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);

  const [text, setText] = useState('');
  const [pinNew, setPinNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [removing, setRemoving] = useState<Note | null>(null);

  if (state?.error && !state.data) return <ErrorBox>{state.error}</ErrorBox>;
  const data = state?.data;
  if (!data) return <LoadingBlock />;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    const r = await sendJson(url, 'POST', { text, pinned: pinNew });
    setSaving(false);
    if (!r.ok) return setFormError(r.error);
    setText('');
    setPinNew(false);
    reload();
  }

  async function togglePin(n: Note) {
    const r = await sendJson(`${url}/${n.id}`, 'PATCH', { pinned: !n.pinned });
    if (!r.ok) setFormError(r.error);
    else reload();
  }

  async function saveEdit() {
    if (!editing) return;
    setFormError('');
    const r = await sendJson(`${url}/${editing.id}`, 'PATCH', { text: editing.text });
    if (!r.ok) return setFormError(r.error);
    setEditing(null);
    reload();
  }

  const mayChange = (n: Note) => canEdit && (n.authorId === data.me || data.canModerate);

  return (
    <div className="space-y-4">
      {canEdit && (
        <Card title="Yangi izoh">
          <form onSubmit={add} className="p-5 space-y-3">
            <label htmlFor="note-new" className="sr-only">
              Izoh matni
            </label>
            <Textarea
              id="note-new"
              rows={3}
              value={text}
              maxLength={MAX_NOTE_LEN}
              onChange={(e) => setText(e.target.value)}
              placeholder="Masalan: ota-onasi bilan kelishuv, o'quvchi haqida muhim ma'lumot..."
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm text-fg-2 cursor-pointer">
                <input type="checkbox" checked={pinNew} onChange={(e) => setPinNew(e.target.checked)} />
                Mahkamlash
              </label>
              <Button type="submit" loading={saving} disabled={text.trim().length === 0}>
                Qo&apos;shish
              </Button>
            </div>
            {formError && editing === null && <ErrorBox>{formError}</ErrorBox>}
          </form>
        </Card>
      )}
      {!canEdit && formError && <ErrorBox>{formError}</ErrorBox>}

      {data.notes.length === 0 ? (
        <EmptyState title="Izohlar yo'q" description="Bu o'quvchi haqida hali izoh yozilmagan." />
      ) : (
        <ul className="space-y-3">
          {data.notes.map((n) => (
            <li key={n.id} className="bg-surface border border-border rounded-2xl p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  {n.pinned && <Badge tone="warning">Mahkamlangan</Badge>}
                  <span className="font-medium text-fg-2">{n.authorName || "Noma'lum"}</span>
                  <time dateTime={n.createdAt}>{formatDateTimeTashkent(n.createdAt)}</time>
                  {n.updatedAt !== n.createdAt && <span>(tahrirlangan)</span>}
                </div>
                {mayChange(n) && (
                  <div className="flex items-center">
                    <IconButton label={n.pinned ? 'Mahkamlashni olib tashlash' : 'Mahkamlash'} onClick={() => togglePin(n)}>
                      {n.pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                    </IconButton>
                    <IconButton label="Tahrirlash" onClick={() => setEditing({ id: n.id, text: n.text })}>
                      <Pencil className="w-4 h-4" />
                    </IconButton>
                    <IconButton label="O'chirish" tone="danger" onClick={() => setRemoving(n)}>
                      <Trash2 className="w-4 h-4" />
                    </IconButton>
                  </div>
                )}
              </div>
              {editing?.id === n.id ? (
                <div className="space-y-2">
                  <label htmlFor={`note-edit-${n.id}`} className="sr-only">
                    Izohni tahrirlash
                  </label>
                  <Textarea
                    id={`note-edit-${n.id}`}
                    rows={3}
                    value={editing.text}
                    maxLength={MAX_NOTE_LEN}
                    onChange={(e) => setEditing({ id: n.id, text: e.target.value })}
                  />
                  {formError && <ErrorBox>{formError}</ErrorBox>}
                  <div className="flex justify-end gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setEditing(null)}>
                      Bekor qilish
                    </Button>
                    <Button size="sm" onClick={saveEdit} disabled={editing.text.trim().length === 0}>
                      Saqlash
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-fg whitespace-pre-wrap break-words">{n.text}</p>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={!!removing}
        title="Izohni o'chirish"
        message="Bu izoh butunlay o'chiriladi. Davom etasizmi?"
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          const r = await sendJson(`${url}/${removing.id}`, 'DELETE');
          if (!r.ok) return r.error;
          reload();
        }}
      />
    </div>
  );
}
