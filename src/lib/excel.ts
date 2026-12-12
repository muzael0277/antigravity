import * as XLSX from 'xlsx';

export function splitFullName(fullName: string): {
  firstName: string;
  lastName: string;
} {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
  };
}

export function joinName(
  firstName: unknown,
  lastName: unknown,
  fallbackFullName?: unknown
): string {
  const f = String(firstName ?? '').trim();
  const l = String(lastName ?? '').trim();
  const combined = [f, l].filter(Boolean).join(' ').trim();
  if (combined) return combined;
  return String(fallbackFullName ?? '').trim();
}

export function normalizePhone(value: unknown): string | null {
  const cleaned = String(value ?? '')
    .replace(/[\s()-]/g, '')
    .trim();
  return cleaned || null;
}

export interface SheetInput {
  name: string;
  rows: Record<string, string | number | null | undefined>[];
}

export function buildWorkbookBuffer(sheets: SheetInput[]): Buffer {
  const wb = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const ws = XLSX.utils.json_to_sheet(
      sheet.rows.length > 0 ? sheet.rows : [{ "Ma'lumot": "Bo'sh" }]
    );
    // Ustun kengligini avtomatik moslash
    const keys = Object.keys(sheet.rows[0] || {});
    if (keys.length > 0) {
      ws['!cols'] = keys.map((k) => {
        const maxLen = Math.max(
          k.length,
          ...sheet.rows.map((r) => String(r[k] ?? '').length)
        );
        return { wch: Math.min(40, Math.max(12, maxLen + 3)) };
      });
    }
    XLSX.utils.book_append_sheet(wb, ws, sheet.name.slice(0, 31));
  }
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function parseExcelRows(buffer: Buffer): Record<string, string>[] {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  const ws = wb.Sheets[firstSheet];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
    defval: '',
  });
  return rawRows.map((row) => {
    const normalized: Record<string, string> = {};
    for (const [key, val] of Object.entries(row)) {
      normalized[key.trim().toLowerCase()] = String(val ?? '').trim();
    }
    return normalized;
  });
}

/** Turli yozilgan ustun nomlaridan qiymat olish */
export function pickCol(row: Record<string, string>, keys: string[]): string {
  for (const k of keys) {
    const v = row[k.toLowerCase()];
    if (v !== undefined && v !== '') return v;
  }
  return '';
}
