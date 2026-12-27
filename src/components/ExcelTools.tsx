'use client';

import { useRef, useState } from 'react';
import { Download, FileSpreadsheet, Loader2, Upload, X } from 'lucide-react';

interface ExcelExportItem {
  label: string;
  href: string;
}

interface ExcelImportOption {
  value: 'students' | 'teachers' | 'parents' | 'leads';
  label: string;
  templateHref: string;
}

export default function ExcelTools({
  exports,
  imports = [],
  onImported,
}: {
  exports: ExcelExportItem[];
  imports?: ExcelImportOption[];
  onImported?: () => void;
}) {
  const [openImport, setOpenImport] = useState(false);
  const [target, setTarget] = useState<ExcelImportOption['value']>(
    imports[0]?.value || 'students'
  );
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<{
    imported: number;
    skipped: number;
    errors: string[];
    credentials?: { fullName: string; login: string; password: string }[];
  } | null>(null);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const activeImport = imports.find((i) => i.value === target) || imports[0];

  function downloadCredentials(rows: { fullName: string; login: string; password: string }[]) {
    // Formula in'ektsiyasidan himoya va CSV qo'shtirnoqlari
    const cell = (v: string) => `"${(/^[=@\t\r]|^[+-](?!\d)/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
    const csv = [['Ism-familiya', 'Login', 'Parol'], ...rows.map((r) => [r.fullName, r.login, r.password])]
      .map((line) => line.map(cell).join(';'))
      .join('\r\n');
    const url = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kirish_parollari.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setError('Avval Excel (.xlsx) faylni tanlang');
      return;
    }
    setUploading(true);
    setError('');
    setResult(null);

    try {
      const fd = new FormData();
      fd.append('target', target);
      fd.append('file', file);
      const res = await fetch('/api/excel/import', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Yuklashda xatolik');
      } else {
        setResult(data);
        if (fileRef.current) fileRef.current.value = '';
        if (data.imported > 0 && onImported) onImported();
      }
    } catch {
      setError('Server bilan aloqa uzildi');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {exports.map((ex) => (
          <a
            key={ex.href}
            href={ex.href}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-success-line bg-success-soft/80 hover:bg-success-soft text-success-ink text-xs sm:text-sm font-semibold transition"
          >
            <Download className="w-4 h-4" />
            {ex.label}
          </a>
        ))}

        {imports.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setOpenImport((v) => !v);
              setResult(null);
              setError('');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-primary-line bg-primary-soft/80 hover:bg-primary-soft text-primary-ink text-xs sm:text-sm font-semibold transition"
          >
            <Upload className="w-4 h-4" />
            Excel&apos;dan yuklash
          </button>
        )}
      </div>

      {openImport && activeImport && (
        <div className="bg-surface p-5 rounded-2xl border border-primary-line shadow-sm space-y-4 animate-fade-in-up">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-fg flex items-center gap-2 text-sm sm:text-base">
              <FileSpreadsheet className="w-5 h-5 text-success-ink" />
              Excel (.xlsx) orqali ommaviy yuklash
            </h3>
            <button aria-label="Yopish"
              type="button"
              onClick={() => setOpenImport(false)}
              className="p-1 text-muted hover:text-fg-2"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleUpload} className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            {imports.length > 1 && (
              <div>
                <label className="block text-xs font-medium text-fg-2 mb-1">
                  Kimlarni yuklaymiz?
                </label>
                <select aria-label="Kimlarni yuklaymiz?"
                  value={target}
                  onChange={(e) => setTarget(e.target.value as ExcelImportOption['value'])}
                  className="w-full px-3 py-2 rounded-xl border border-border text-sm bg-surface"
                >
                  {imports.map((imp) => (
                    <option key={imp.value} value={imp.value}>
                      {imp.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-fg-2 mb-1">
                Excel fayl (.xlsx, max 5 MB)
              </label>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="w-full text-xs text-fg-2 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-surface-3 file:text-fg-2 hover:file:bg-surface-4"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={uploading}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold transition disabled:opacity-60"
              >
                {uploading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                Yuklash
              </button>
              <a
                href={activeImport.templateHref}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border hover:bg-surface-2 text-fg-2 text-xs font-semibold transition"
              >
                <Download className="w-3.5 h-3.5" />
                Shablon (.xlsx)
              </a>
            </div>
          </form>

          <p className="text-xs text-muted">
            Eslatma: Excel&apos;da <strong>Ism</strong> va <strong>Familiya</strong> alohida ustunlarda bo&apos;lishi kerak. Namuna uchun &quot;Shablon (.xlsx)&quot; tugmasini bosing. <strong>Parol</strong> ustuni bo&apos;sh bo&apos;lsa, tizim har kimga alohida parol yaratadi.
          </p>

          {error && (
            <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-xs">
              {error}
            </div>
          )}

          {result && (
            <div className="p-3.5 rounded-xl bg-success-soft border border-success-line text-success-ink text-xs space-y-1">
              <p className="font-semibold">
                Yuklandi: {result.imported} ta &bull; O&apos;tkazib yuborildi: {result.skipped} ta
              </p>
              {!!result.credentials?.length && (
                <div className="pt-1 space-y-1">
                  <p>
                    {result.credentials.length} ta parol tizim tomonidan yaratildi. Ular faqat hozir ko&apos;rinadi,
                    hoziroq yuklab oling.
                  </p>
                  <button
                    type="button"
                    onClick={() => downloadCredentials(result.credentials!)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-success-line bg-surface font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Login va parollar (.csv)
                  </button>
                </div>
              )}
              {result.errors.length > 0 && (
                <ul className="list-disc list-inside text-danger-ink space-y-0.5 mt-1">
                  {result.errors.map((err, idx) => (
                    <li key={idx}>{err}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
