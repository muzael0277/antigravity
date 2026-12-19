'use client';

/**
 * Shartnoma yaratish: server markaz, o'quvchi, ota-ona va guruhlar ma'lumotlari bilan to'ldirilgan qoralamani
 * beradi; xodim matnni tahrirlaydi, saqlaydi (raqam SH-YYYY-NNNN saqlash paytida beriladi) va A4 da chop etadi.
 */
import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Input, Textarea } from '@/components/ui/Field';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import { printHtml } from '@/lib/print-html';
import { A4_SIZE, buildContractHtml } from '@/lib/student-print';
import { MAX_CONTRACT_CHARS, MAX_DOCUMENT_TITLE } from '@/lib/student-documents';
import { ErrorBox } from './parts';

interface Draft {
  title: string;
  text: string;
  missing: string[];
  numberToken: string;
}

/** Saqlangan shartnomani olib, A4 da chop etadi */
export async function printSavedContract(studentId: string, documentId: string, centerName: string): Promise<string> {
  const r = await fetchJson<{ document?: { title: string; number: string | null; content: string }; error?: string }>(
    `/api/students/${studentId}/documents/${documentId}`
  );
  if (!r.ok || !r.data.document) return r.data.error || "Shartnomani yuklab bo'lmadi";
  const d = r.data.document;
  printHtml(buildContractHtml({ centerName, title: d.title, number: d.number, text: d.content }), A4_SIZE);
  return '';
}

export default function ContractDialog({
  open,
  studentId,
  centerName,
  onClose,
  onCreated,
}: {
  open: boolean;
  studentId: string;
  centerName: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  return (
    <Modal open={open} title="Shartnoma yaratish" onClose={onClose} size="lg">
      {open && <ContractBody studentId={studentId} centerName={centerName} onClose={onClose} onCreated={onCreated} />}
    </Modal>
  );
}

function ContractBody({
  studentId,
  centerName,
  onClose,
  onCreated,
}: {
  studentId: string;
  centerName: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [loaded, setLoaded] = useState<{ draft: Draft | null; error: string } | null>(null);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<{ id: string; number: string } | null>(null);

  useEffect(() => {
    let alive = true;
    fetchJson<Draft & { error?: string }>(`/api/students/${studentId}/documents?draft=contract`).then((r) => {
      if (!alive) return;
      if (r.ok) {
        setTitle(r.data.title);
        setText(r.data.text);
        setLoaded({ draft: r.data, error: '' });
      } else setLoaded({ draft: null, error: r.data.error || "Qoralamani yuklab bo'lmadi" });
    });
    return () => {
      alive = false;
    };
  }, [studentId]);

  if (!loaded) return <p className="text-sm text-muted py-8 text-center">Qoralama tayyorlanmoqda...</p>;
  if (!loaded.draft) return <ErrorBox>{loaded.error}</ErrorBox>;
  const draft = loaded.draft;

  async function save() {
    setSaving(true);
    setError('');
    const r = await sendJson<{ document?: { id: string; number: string } }>(
      `/api/students/${studentId}/documents`,
      'POST',
      { title, content: text }
    );
    setSaving(false);
    if (!r.ok || !r.data.document) return setError(r.error || 'Saqlab bo‘lmadi');
    setSaved({ id: r.data.document.id, number: r.data.document.number });
    onCreated();
  }

  async function print() {
    if (!saved) return;
    const err = await printSavedContract(studentId, saved.id, centerName);
    if (err) setError(err);
  }

  if (saved) {
    return (
      <div className="space-y-4">
        <div role="status" className="p-4 rounded-xl bg-success-soft border border-success-line text-success-ink text-sm">
          Shartnoma saqlandi: <strong className="font-mono">{saved.number}</strong>. U &laquo;Hujjatlar&raquo; bo&apos;limida turadi.
        </div>
        {error && <ErrorBox>{error}</ErrorBox>}
        <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Yopish
          </Button>
          <Button icon={<Printer className="w-4 h-4" />} onClick={print}>
            A4 da chop etish
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {draft.missing.length > 0 && (
        <div role="status" className="p-3 rounded-xl bg-warning-soft border border-warning-line text-warning-ink text-sm">
          Ba&apos;zi ma&apos;lumotlar topilmadi va bo&apos;sh qoldi: {draft.missing.join(', ')}. Matnni saqlashdan oldin to&apos;ldiring.
        </div>
      )}
      <div>
        <label htmlFor="contract-title" className="block text-xs font-medium text-fg-2 mb-1">
          Sarlavha
        </label>
        <Input id="contract-title" value={title} maxLength={MAX_DOCUMENT_TITLE} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div>
        <label htmlFor="contract-text" className="block text-xs font-medium text-fg-2 mb-1">
          Shartnoma matni
        </label>
        <Textarea
          id="contract-text"
          rows={16}
          value={text}
          maxLength={MAX_CONTRACT_CHARS}
          onChange={(e) => setText(e.target.value)}
          className="font-mono text-xs leading-relaxed"
          aria-describedby="contract-hint"
        />
        <p id="contract-hint" className="mt-1 text-xs text-muted">
          <code>{draft.numberToken}</code> belgisini o&apos;zgartirmang: shartnoma raqami saqlash paytida avtomatik beriladi.
        </p>
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3">
        <Button variant="secondary" onClick={onClose}>
          Bekor qilish
        </Button>
        <Button loading={saving} onClick={save} disabled={text.trim().length === 0}>
          Saqlash va raqam berish
        </Button>
      </div>
    </div>
  );
}
