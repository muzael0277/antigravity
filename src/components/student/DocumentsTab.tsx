'use client';

/**
 * O'quvchi hujjatlari: shartnomalar (raqamli, matn ko'rinishida) va yuklangan fayllar (pasport, sertifikat va b.).
 * Fayllar `documents/[did]` orqali yuklab olinadi; ichki saqlash yo'li hech qachon ko'rsatilmaydi.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FilePlus2, FileText, Printer, Trash2, Upload } from 'lucide-react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import EmptyState from '@/components/ui/EmptyState';
import Modal from '@/components/ui/Modal';
import { Input, Select } from '@/components/ui/Field';
import { Badge } from '@/components/ui/Badge';
import { IconButton } from '@/components/ui/RowActions';
import { Table, THead, TH, TD, tbodyClass, trClass } from '@/components/ui/Table';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import {
  DOCUMENT_KIND_LABELS,
  MAX_DOCUMENT_BYTES,
  MAX_DOCUMENT_TITLE,
  UPLOAD_KINDS,
  type DocumentKind,
} from '@/lib/student-documents';
import ContractDialog, { printSavedContract } from './ContractDialog';
import { Card, ErrorBox, LoadingBlock, fmtIsoDate } from './parts';

interface Doc {
  id: string;
  kind: DocumentKind;
  title: string;
  number: string | null;
  hasFile: boolean;
  fileName: string | null;
  fileSize: number | null;
  mimeType: string | null;
  createdByName: string | null;
  createdAt: string;
}

interface DocsResponse {
  documents: Doc[];
  canEdit: boolean;
}

const fmtSize = (n: number | null) => (n === null ? '—' : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default function DocumentsTab({
  studentId,
  centerName,
  canArchive,
  contractOpen,
  onContractClose,
  onCountChange,
}: {
  studentId: string;
  centerName: string;
  /** Shartnomani o'chirish uchun `students archive` huquqi kerak */
  canArchive: boolean;
  /** Tepadagi "Shartnoma yaratish" amali shu bayroq orqali dialogni ochadi */
  contractOpen: boolean;
  onContractClose: () => void;
  onCountChange: (n: number) => void;
}) {
  const url = `/api/students/${studentId}/documents`;
  const [version, setVersion] = useState(0);
  const key = `${studentId}:${version}`;
  const [state, setState] = useState<{ key: string; data: DocsResponse | null; error: string } | null>(null);
  const countCb = useRef(onCountChange);
  useEffect(() => {
    countCb.current = onCountChange;
  });

  useEffect(() => {
    let alive = true;
    fetchJson<DocsResponse & { error?: string }>(url).then((r) => {
      if (!alive) return;
      if (r.ok) {
        setState({ key, data: r.data, error: '' });
        countCb.current(r.data.documents.length);
      } else setState({ key, data: null, error: r.data.error || "Hujjatlarni yuklab bo'lmadi" });
    });
    return () => {
      alive = false;
    };
  }, [url, key]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [removing, setRemoving] = useState<Doc | null>(null);
  const [actionError, setActionError] = useState('');

  if (state?.error && !state.data) return <ErrorBox>{state.error}</ErrorBox>;
  const data = state?.data;
  if (!data) return <LoadingBlock />;

  async function print(d: Doc) {
    setActionError('');
    const err = await printSavedContract(studentId, d.id, centerName);
    if (err) setActionError(err);
  }

  return (
    <div className="space-y-4">
      {data.canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button icon={<Upload className="w-4 h-4" />} variant="secondary" onClick={() => setUploadOpen(true)}>
            Fayl yuklash
          </Button>
        </div>
      )}
      {actionError && <ErrorBox>{actionError}</ErrorBox>}

      <Card title={`Hujjatlar (${data.documents.length})`}>
        {data.documents.length === 0 ? (
          <EmptyState
            icon={<FilePlus2 className="w-6 h-6" />}
            title="Hujjatlar yo'q"
            description="Shartnoma yarating yoki pasport, sertifikat kabi fayllarni yuklang."
          />
        ) : (
          <Table minWidth={640} caption="O'quvchi hujjatlari">
            <THead>
              <tr>
                <TH>Hujjat</TH>
                <TH>Turi</TH>
                <TH>Sana</TH>
                <TH>Kim qo&apos;shgan</TH>
                <TH className="text-right">Amallar</TH>
              </tr>
            </THead>
            <tbody className={tbodyClass}>
              {data.documents.map((d) => (
                <tr key={d.id} className={trClass}>
                  <TD>
                    <div className="flex items-start gap-2">
                      <FileText className="w-4 h-4 mt-0.5 text-muted shrink-0" aria-hidden />
                      <div className="min-w-0">
                        <p className="font-medium text-fg break-words">{d.title}</p>
                        <p className="text-[11px] text-muted">
                          {d.number ? <span className="font-mono">{d.number}</span> : d.fileName}
                          {d.hasFile && ` · ${fmtSize(d.fileSize)}`}
                        </p>
                      </div>
                    </div>
                  </TD>
                  <TD>
                    <Badge tone={d.kind === 'CONTRACT' ? 'primary' : 'neutral'}>{DOCUMENT_KIND_LABELS[d.kind] ?? d.kind}</Badge>
                  </TD>
                  <TD className="whitespace-nowrap text-muted">{fmtIsoDate(d.createdAt)}</TD>
                  <TD className="text-muted">{d.createdByName || '—'}</TD>
                  <TD>
                    <div className="flex items-center justify-end gap-0.5">
                      {d.hasFile ? (
                        <a
                          href={`${url}/${d.id}`}
                          download
                          title="Yuklab olish"
                          aria-label="Yuklab olish"
                          className="p-2 rounded-lg text-muted hover:text-primary-ink hover:bg-primary-soft transition"
                        >
                          <Download className="w-4 h-4" />
                        </a>
                      ) : (
                        <IconButton label="Chop etish" onClick={() => print(d)}>
                          <Printer className="w-4 h-4" />
                        </IconButton>
                      )}
                      {data.canEdit && (d.kind !== 'CONTRACT' || canArchive) && (
                        <IconButton label="O'chirish" tone="danger" onClick={() => setRemoving(d)}>
                          <Trash2 className="w-4 h-4" />
                        </IconButton>
                      )}
                    </div>
                  </TD>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <ContractDialog
        open={contractOpen}
        studentId={studentId}
        centerName={centerName}
        onClose={onContractClose}
        onCreated={reload}
      />
      <UploadDialog open={uploadOpen} studentId={studentId} onClose={() => setUploadOpen(false)} onUploaded={reload} />
      <ConfirmDialog
        open={!!removing}
        title="Hujjatni o'chirish"
        message={
          removing?.kind === 'CONTRACT'
            ? `Shartnoma ${removing.number ?? ''} o'chiriladi. Raqamlar ketma-ketligida bo'shliq qoladi va amal jurnalga yoziladi.`
            : `"${removing?.title ?? ''}" hujjati o'chiriladi.`
        }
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

function UploadDialog({
  open,
  studentId,
  onClose,
  onUploaded,
}: {
  open: boolean;
  studentId: string;
  onClose: () => void;
  onUploaded: () => void;
}) {
  return (
    <Modal open={open} title="Hujjat yuklash" onClose={onClose} size="sm">
      {open && <UploadBody studentId={studentId} onClose={onClose} onUploaded={onUploaded} />}
    </Modal>
  );
}

function UploadBody({ studentId, onClose, onUploaded }: { studentId: string; onClose: () => void; onUploaded: () => void }) {
  const [kind, setKind] = useState<string>(UPLOAD_KINDS[0]);
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return setError('Faylni tanlang');
    if (file.size > MAX_DOCUMENT_BYTES) return setError('Fayl hajmi 5 MB dan oshmasin');
    setSaving(true);
    setError('');
    const form = new FormData();
    form.append('file', file);
    form.append('kind', kind);
    if (title.trim()) form.append('title', title.trim());
    try {
      const res = await fetch(`/api/students/${studentId}/documents`, { method: 'POST', body: form });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Yuklab bo‘lmadi');
        return;
      }
      onUploaded();
      onClose();
    } catch {
      setError('Server bilan aloqa uzildi');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <ErrorBox>{error}</ErrorBox>}
      <div>
        <label htmlFor="doc-kind" className="block text-xs font-medium text-fg-2 mb-1">
          Hujjat turi
        </label>
        <Select id="doc-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
          {UPLOAD_KINDS.map((k) => (
            <option key={k} value={k}>
              {DOCUMENT_KIND_LABELS[k]}
            </option>
          ))}
        </Select>
      </div>
      <div>
        <label htmlFor="doc-title" className="block text-xs font-medium text-fg-2 mb-1">
          Nomi (ixtiyoriy)
        </label>
        <Input id="doc-title" value={title} maxLength={MAX_DOCUMENT_TITLE} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div>
        <label htmlFor="doc-file" className="block text-xs font-medium text-fg-2 mb-1">
          Fayl
        </label>
        <input
          id="doc-file"
          type="file"
          accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="block w-full text-sm text-fg-2"
          required
        />
        <p className="mt-1 text-xs text-muted">PDF, rasm (JPG, PNG, WEBP) yoki Word fayli, 5 MB gacha.</p>
      </div>
      <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3">
        <Button variant="secondary" onClick={onClose}>
          Bekor qilish
        </Button>
        <Button type="submit" loading={saving} disabled={!file}>
          Yuklash
        </Button>
      </div>
    </form>
  );
}
