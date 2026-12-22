import ExcelJS from 'exceljs';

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

/** Excel (.xlsx) faylini xotirada yaratish */
export async function buildWorkbookBuffer(sheets: SheetInput[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const sheet of sheets) {
    const rows = sheet.rows.length > 0 ? sheet.rows : [{ "Ma'lumot": "Bo'sh" }];
    const keys = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
    const ws = wb.addWorksheet(sheet.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet');
    ws.columns = keys.map((k) => {
      const maxLen = Math.max(k.length, ...rows.map((r) => String(r[k] ?? '').length));
      return { header: k, key: k, width: Math.min(40, Math.max(12, maxLen + 3)) };
    });
    ws.getRow(1).font = { bold: true };
    for (const r of rows) {
      const clean: Record<string, string | number | null> = {};
      for (const k of keys) {
        const v = r[k];
        // Formula in'ektsiyasidan himoya (=, +, -, @ bilan boshlangan matnlar)
        clean[k] =
          typeof v === 'string' && /^[=+\-@\t\r]/.test(v) && !/^[-+]?\d/.test(v) ? `'${v}` : (v ?? null);
      }
      ws.addRow(clean);
    }
  }
  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr as ArrayBuffer);
}

function cellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    const d = value;
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((t) => t.text).join('');
    if ('text' in value) return String(value.text ?? '');
    if ('result' in value) return cellToString(value.result as ExcelJS.CellValue);
    if ('error' in value) return '';
    return '';
  }
  return String(value);
}

/** Maksimal qator soni (juda katta fayllar serverni band qilmasligi uchun) */
export const MAX_IMPORT_ROWS = 2000;

/** Birinchi varaqdagi qatorlarni { ustun_nomi_kichik_harfda: qiymat } ko'rinishida o'qish */
export async function parseExcelRows(buffer: Buffer): Promise<Record<string, string>[]> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    return [];
  }
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const headers: string[] = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => {
    headers[col] = cellToString(cell.value).trim().toLowerCase();
  });
  const result: Record<string, string>[] = [];
  for (let r = 2; r <= ws.rowCount && result.length < MAX_IMPORT_ROWS; r++) {
    const row = ws.getRow(r);
    const obj: Record<string, string> = Object.create(null);
    let hasValue = false;
    row.eachCell({ includeEmpty: false }, (cell, col) => {
      const key = headers[col];
      if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype') return;
      const v = cellToString(cell.value).trim();
      if (v) hasValue = true;
      obj[key] = v;
    });
    if (hasValue) result.push(obj);
  }
  return result;
}

/** Turli yozilgan ustun nomlaridan qiymat olish */
export function pickCol(row: Record<string, string>, keys: string[]): string {
  for (const k of keys) {
    const v = row[k.toLowerCase()];
    if (v !== undefined && v !== '') return v;
  }
  return '';
}

/** Eski qarzlar uchun bo'sh Excel shablon: 1-varaq ustunlar, 2-varaq yo'riqnoma */
export async function buildOpeningDebtTemplate(headers: readonly string[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Eski qarzlar');
  ws.columns = headers.map((h) => ({ header: h, key: h, width: Math.max(18, h.length + 4) }));
  ws.getRow(1).font = { bold: true };
  // Telefon va sana matn sifatida qolsin (Excel raqamga/sanaga aylantirib yubormasin)
  // ID, telefon va sana matn bo'lib qolsin (Excel raqam yoki sanaga aylantirmasin)
  for (const name of ['ID', 'Telefon', 'Sana']) {
    const idx = headers.findIndex((h) => h.startsWith(name));
    if (idx >= 0) ws.getColumn(idx + 1).numFmt = '@';
  }
  const help = wb.addWorksheet("Yo'riqnoma");
  help.columns = [{ header: "Qanday to'ldiriladi", key: 'a', width: 100 }];
  help.getRow(1).font = { bold: true };
  for (const line of [
    "Har bir qatorga bitta o'quvchi va uning EXXO CRM'gacha bo'lgan qarzi yoziladi.",
    "ID (ixtiyoriy): o'quvchining EXXO CRM'dagi ID raqami (masalan GL4821). Yozilsa, o'quvchi shu bo'yicha topiladi.",
    "Telefon: ID bo'lmasa, o'quvchi EXXO CRM'da qaysi raqam bilan kiritilgan bo'lsa, o'sha (masalan +998901234567).",
    "ID ham, telefon ham bo'lmasa, ism-familiya EXXO CRM'dagidek to'liq yozilishi kerak.",
    "Qarz summasi: so'mda, masalan 350000 yoki 350 000.",
    "Sana (ixtiyoriy): qarz qachondan beri, masalan 01.09.2026. Bo'sh qolsa, bugungi sana yoziladi.",
    "Izoh (ixtiyoriy): masalan \"Sentyabr-oktyabr oylari uchun\".",
    "O'quvchilar avval EXXO CRM'ga kiritilgan bo'lishi kerak. Fayl yuklangach, saqlashdan oldin tekshiruv natijasi ko'rsatiladi.",
  ]) {
    help.addRow({ a: line });
  }
  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr as ArrayBuffer);
}
