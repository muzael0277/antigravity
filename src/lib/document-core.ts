// Hujjat generatori — sof qoidalar va HTML quruvchilar (Phase 16). Bazaga/tarmoqqa bog'liq emas.
// Barcha dinamik qiymatlar `escapeHtml` dan o'tadi. Mavjud chek/kirish kartasi/shartnoma kodiga tegmaydi.
import { escapeHtml, receiptPaperCss } from './receipt-core.ts';
import { renderTemplate } from './contract-template.ts';

// ---------------------------------------------------------------------------
// Qog'oz o'lchamlari
// ---------------------------------------------------------------------------
export const PAPERS = ['58', '80', 'A5', 'A4', 'CARD'] as const;
export type Paper = (typeof PAPERS)[number];
export const PAPER_LABELS: Record<Paper, string> = { '58': 'Chek 58 mm', '80': 'Chek 80 mm', A5: 'A5', A4: 'A4', CARD: 'Karta (86×54 mm)' };
export const isPaper = (v: unknown): v is Paper => typeof v === 'string' && (PAPERS as readonly string[]).includes(v);

/** Chop etish oynasi o'lchami (mm) — `printHtml` uchun */
export const PAPER_WINDOW: Record<Paper, { widthMm: number; heightMm: number }> = {
  '58': { widthMm: 58, heightMm: 200 }, '80': { widthMm: 80, heightMm: 200 }, A5: { widthMm: 148, heightMm: 210 }, A4: { widthMm: 210, heightMm: 297 }, CARD: { widthMm: 86, heightMm: 54 },
};

export { receiptPaperCss };

// ---------------------------------------------------------------------------
// Hujjat turlari
// ---------------------------------------------------------------------------
export const DOC_KINDS = ['STUDENT_ID_CARD', 'PARENT_LOGIN_CARD', 'OFFER', 'CERTIFICATE', 'DIPLOMA', 'ATTENDANCE_SHEET'] as const;
export type DocKind = (typeof DOC_KINDS)[number];
export const isDocKind = (v: unknown): v is DocKind => typeof v === 'string' && (DOC_KINDS as readonly string[]).includes(v);

export const DOC_LABELS: Record<DocKind, string> = {
  STUDENT_ID_CARD: "O'quvchi ID kartasi", PARENT_LOGIN_CARD: 'Ota-ona kirish kartasi', OFFER: 'Ommaviy oferta', CERTIFICATE: 'Sertifikat', DIPLOMA: 'Diplom', ATTENDANCE_SHEET: 'Davomat varag‘i',
};
export const DOC_PREFIX: Record<DocKind, string> = { STUDENT_ID_CARD: 'ID', PARENT_LOGIN_CARD: 'PL', OFFER: 'OFR', CERTIFICATE: 'CERT', DIPLOMA: 'DIPL', ATTENDANCE_SHEET: 'ATT' };

/** Har tur uchun ruxsat etilgan qog'oz o'lchamlari (birinchisi — standart) */
export const KIND_PAPERS: Record<DocKind, readonly Paper[]> = {
  STUDENT_ID_CARD: ['CARD'], PARENT_LOGIN_CARD: ['CARD'], OFFER: ['A4', 'A5'], CERTIFICATE: ['A4', 'A5'], DIPLOMA: ['A4', 'A5'], ATTENDANCE_SHEET: ['A4', 'A5'],
};
/** Matnli shablon tahrirlanadigan turlar */
export const KIND_EDITABLE: Record<DocKind, boolean> = { STUDENT_ID_CARD: false, PARENT_LOGIN_CARD: false, OFFER: true, CERTIFICATE: true, DIPLOMA: true, ATTENDANCE_SHEET: false };
/** Parolli kartalar raqamlanmaydi va tarixga yozilmaydi (parol saqlanmaydi) */
export const KIND_NUMBERED: Record<DocKind, boolean> = { STUDENT_ID_CARD: true, PARENT_LOGIN_CARD: false, OFFER: true, CERTIFICATE: true, DIPLOMA: true, ATTENDANCE_SHEET: true };
/** QR ko'rsatiladigan turlar (tekshiruv uchun) */
export const KIND_QR: Record<DocKind, boolean> = { STUDENT_ID_CARD: true, PARENT_LOGIN_CARD: false, OFFER: true, CERTIFICATE: true, DIPLOMA: true, ATTENDANCE_SHEET: false };
/** Kimga beriladi */
export const KIND_HOLDER: Record<DocKind, 'student' | 'parent' | 'group' | 'none'> = {
  STUDENT_ID_CARD: 'student', PARENT_LOGIN_CARD: 'parent', OFFER: 'none', CERTIFICATE: 'student', DIPLOMA: 'student', ATTENDANCE_SHEET: 'group',
};
/** Foydalanuvchi to'ldiradigan qo'shimcha maydonlar */
export const KIND_FIELDS: Record<DocKind, ReadonlyArray<{ key: string; label: string }>> = {
  STUDENT_ID_CARD: [{ key: 'validUntil', label: 'Amal qilish sanasi' }],
  PARENT_LOGIN_CARD: [],
  OFFER: [{ key: 'effectiveDate', label: 'Kuchga kirish sanasi' }],
  CERTIFICATE: [{ key: 'courseName', label: 'Kurs nomi' }, { key: 'completionDate', label: 'Tamomlagan sana' }, { key: 'hours', label: 'Soat' }, { key: 'score', label: 'Natija' }],
  DIPLOMA: [{ key: 'courseName', label: 'Dastur nomi' }, { key: 'completionDate', label: 'Bitirgan sana' }, { key: 'specialty', label: 'Yo‘nalish' }, { key: 'score', label: 'Natija' }],
  ATTENDANCE_SHEET: [{ key: 'month', label: 'Oy (YYYY-MM)' }],
};
export const COMMON_PLACEHOLDERS = ['centerName', 'centerPhone', 'centerAddress', 'documentNumber', 'issueDate', 'directorName', 'studentName', 'studentCode', 'groupName'];
export function placeholdersFor(kind: DocKind): string[] {
  return [...COMMON_PLACEHOLDERS, ...KIND_FIELDS[kind].map((f) => f.key)];
}

export const DEFAULT_TITLES: Record<DocKind, string> = {
  STUDENT_ID_CARD: "O'QUVCHI KARTASI", PARENT_LOGIN_CARD: 'OTA-ONA KIRISH KARTASI', OFFER: 'OMMAVIY OFERTA', CERTIFICATE: 'SERTIFIKAT', DIPLOMA: 'DIPLOM', ATTENDANCE_SHEET: 'DAVOMAT VARAG‘I',
};
export const DEFAULT_BODIES: Record<DocKind, string> = {
  STUDENT_ID_CARD: '',
  PARENT_LOGIN_CARD: '',
  ATTENDANCE_SHEET: '',
  CERTIFICATE: "Ushbu sertifikat {{studentName}} «{{courseName}}» kursini {{completionDate}} sanasida muvaffaqiyatli tamomlaganini tasdiqlaydi.\n\nDavomiyligi: {{hours}} soat. Natija: {{score}}.",
  DIPLOMA: "{{studentName}} {{centerName}} markazida «{{courseName}}» dasturi bo'yicha to'liq ta'lim olib, {{completionDate}} sanasida bitirgani uchun ushbu diplom bilan taqdirlanadi.\n\nYo'nalish: {{specialty}}. Natija: {{score}}.",
  OFFER: `{{centerName}} (keyingi o'rinlarda — «Markaz») ushbu ommaviy oferta orqali ta'lim xizmatlaridan foydalanish shartlarini e'lon qiladi.

1. Umumiy qoidalar. Ushbu oferta {{effectiveDate}} sanasidan kuchga kiradi. Markaz xizmatidan foydalanish yoki to'lovni amalga oshirish oferta shartlarini to'liq qabul qilishni anglatadi.

2. Xizmat va to'lov. Ta'lim xizmati guruh jadvali bo'yicha ko'rsatiladi. To'lov har oy oldindan amalga oshiriladi; to'lov summasi va chegirmalar o'quvchi hisobida ko'rinadi.

3. Qaytarish. Pul qaytarish Markaz qoidalariga muvofiq, to'lov tarixida rasmiylashtiriladi va chek bilan tasdiqlanadi.

4. Shaxsiy ma'lumotlar. Markaz o'quvchi va ota-ona ma'lumotlarini faqat ta'lim jarayonini yuritish uchun ishlatadi va uchinchi shaxslarga bermaydi.

5. Aloqa. Manzil: {{centerAddress}}. Telefon: {{centerPhone}}.`,
};

export interface DocOptions { paper: Paper; accent: string; showLogo: boolean; showQr: boolean; footer: string | null }
const HEX = /^#[0-9a-fA-F]{6}$/;
export function normalizeDocOptions(kind: DocKind, raw: unknown): DocOptions {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const allowed = KIND_PAPERS[kind];
  return {
    paper: isPaper(r.paper) && allowed.includes(r.paper) ? r.paper : allowed[0],
    accent: typeof r.accent === 'string' && HEX.test(r.accent) ? r.accent : '#1d4ed8',
    showLogo: r.showLogo !== false,
    showQr: KIND_QR[kind] && r.showQr !== false,
    footer: typeof r.footer === 'string' && r.footer.trim() ? r.footer.trim().slice(0, 200) : null,
  };
}
export function validateTemplateInput(kind: DocKind, raw: unknown): { ok: true; title: string | null; body: string | null; options: DocOptions } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null) as Record<string, unknown> | null;
  if (!r) return { ok: false, error: "So'rov noto'g'ri" };
  const title = typeof r.title === 'string' && r.title.trim() ? r.title.trim().slice(0, 100) : null;
  let body: string | null = null;
  if (KIND_EDITABLE[kind] && typeof r.body === 'string' && r.body.trim()) {
    body = r.body.replace(/\r\n/g, '\n').trim();
    if (body.length > 8000) return { ok: false, error: "Matn 8000 belgidan oshmasin" };
    const known = new Set(placeholdersFor(kind));
    const bad = unknownPlaceholders(body, known);
    if (bad.length > 0) return { ok: false, error: `Noma'lum o'rinbosar: ${bad.map((b) => `{{${b}}}`).join(', ')}` };
  }
  if (r.options && typeof r.options === 'object' && isPaper((r.options as Record<string, unknown>).paper) && !KIND_PAPERS[kind].includes((r.options as Record<string, unknown>).paper as Paper)) {
    return { ok: false, error: "Bu hujjat uchun bunday qog'oz o'lchami yo'q" };
  }
  return { ok: true, title, body, options: normalizeDocOptions(kind, r.options) };
}
const TOKEN = /\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g;
export function unknownPlaceholders(text: string, known: ReadonlySet<string>): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(TOKEN)) if (!known.has(m[1])) out.add(m[1]);
  return [...out];
}

// ---------------------------------------------------------------------------
// Ketma-ket raqam va tekshiruv tokeni
// ---------------------------------------------------------------------------
export const formatDocNumber = (kind: DocKind, year: number, seq: number): string => `${DOC_PREFIX[kind]}-${year}-${String(seq).padStart(6, '0')}`;
export function nextDocSeq(existingSeqs: ReadonlyArray<number>): number {
  let max = 0;
  for (const s of existingSeqs) if (Number.isInteger(s) && s > max) max = s;
  return max + 1;
}
/** Tasodifiy 24 belgili kalit (base64url, 144 bit). Shaxsiy ma'lumot YO'Q: faqat tasodifiy qator. */
export function generateVerifyToken(rand: (n: number) => Uint8Array = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))): string {
  const bytes = rand(18);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export const isVerifyToken = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{24}$/.test(v);
export const verifyUrl = (origin: string, token: string): string => `${origin.replace(/\/+$/, '')}/verify/${token}`;

/** Ommaviy tekshiruv sahifasi uchun: to'liq ism o'rniga "Ali V." */
export function maskHolder(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '—';
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[1][0]?.toUpperCase() ?? ''}.`;
}

// ---------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------
export interface DocView {
  kind: DocKind;
  options: DocOptions;
  centerName: string;
  logoUrl: string | null;
  title: string;
  /** Allaqachon qiymatlari qo'yilgan matn (bo'sh qatorlar — abzaslar) */
  body: string;
  holderName: string;
  /** null — namuna (raqamsiz); belgi chiqadi */
  number: string | null;
  issueDate: string;
  directorName: string | null;
  qrSvg: string | null;
  card?: { studentCode: string | null; groupName: string | null; validUntil: string | null };
  loginCard?: { login: string; password: string; loginUrl: string };
  sheet?: { groupName: string; month: string; students: string[]; days: string[] };
}

export function renderBody(template: string, vars: Record<string, string | undefined>): string {
  return renderTemplate(template, vars).text;
}
const paragraphs = (text: string): string => text.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('');
const logo = (v: DocView, h: string) => (v.options.showLogo && v.logoUrl ? `<img class="logo" src="${escapeHtml(v.logoUrl)}" alt="" style="height:${h}">` : '');
const sample = (v: DocView) => (v.number ? '' : '<div class="wm">NAMUNA</div>');
const qr = (v: DocView, size: string) => (v.options.showQr && v.qrSvg ? `<div class="qr" style="width:${size}">${v.qrSvg}</div>` : '');

const baseCss = (accent: string) => `*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#111}body{font-family:Arial,Helvetica,sans-serif;position:relative}
.wm{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;font-size:90px;font-weight:700;color:rgba(0,0,0,.07);transform:rotate(-25deg);pointer-events:none}
.qr svg{width:100%;height:auto;display:block}.acc{color:${accent}}`;

function page(title: string, css: string, body: string): string {
  return `<!DOCTYPE html><html lang="uz"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${css}</style></head><body>${body}</body></html>`;
}

function certificateHtml(v: DocView, landscape: boolean): string {
  const a4 = v.options.paper === 'A4';
  const size = `${v.options.paper}${landscape ? ' landscape' : ''}`;
  const css = `${baseCss(v.options.accent)}@page{size:${size};margin:0}
body{width:${a4 ? '297mm' : '210mm'};height:${a4 ? '210mm' : '148mm'};padding:${a4 ? '12mm' : '8mm'}}
.frame{height:100%;border:3px double ${v.options.accent};padding:${a4 ? '12mm' : '7mm'};text-align:center;display:flex;flex-direction:column;justify-content:space-between}
.center{font-size:${a4 ? '20px' : '15px'};font-weight:700}.title{font-size:${a4 ? '46px' : '30px'};letter-spacing:.12em;font-weight:700;margin:2mm 0}
.name{font-size:${a4 ? '34px' : '24px'};font-weight:700;border-bottom:1px solid #999;display:inline-block;padding:0 8mm 1mm}
.txt{font-size:${a4 ? '17px' : '13px'};line-height:1.6;max-width:85%;margin:0 auto}.txt p{margin:2mm 0}
.foot{display:flex;justify-content:space-between;align-items:flex-end;font-size:${a4 ? '14px' : '11px'};text-align:left}.num{font-family:"Courier New",monospace}`;
  return page(`${v.title} ${v.number ?? ''}`, css, `${sample(v)}<div class="frame"><div>${logo(v, a4 ? '18mm' : '12mm')}<div class="center">${escapeHtml(v.centerName)}</div><div class="title acc">${escapeHtml(v.title)}</div></div>
<div><div class="name">${escapeHtml(v.holderName)}</div><div class="txt">${paragraphs(v.body)}</div></div>
<div class="foot"><div><div>Sana: ${escapeHtml(v.issueDate)}</div><div class="num">№ ${escapeHtml(v.number ?? '—')}</div></div><div>${v.directorName ? `Direktor: ${escapeHtml(v.directorName)}<br>` : ''}<span style="display:inline-block;width:40mm;border-bottom:1px solid #111;margin-top:6mm"></span></div>${qr(v, a4 ? '24mm' : '18mm')}</div></div>${v.options.footer ? `<div class="c" style="text-align:center;font-size:10px">${escapeHtml(v.options.footer)}</div>` : ''}`);
}

function offerHtml(v: DocView): string {
  const a4 = v.options.paper === 'A4';
  const css = `${baseCss(v.options.accent)}@page{size:${v.options.paper};margin:${a4 ? '15mm' : '10mm'}}body{font-size:${a4 ? '13px' : '11px'};line-height:1.5}
h1{font-size:${a4 ? '20px' : '16px'};text-align:center;margin:3mm 0}.hd{display:flex;justify-content:space-between;align-items:center}p{margin:2mm 0;text-align:justify}.meta{color:#555;font-size:11px}.foot{margin-top:8mm;display:flex;justify-content:space-between;align-items:flex-end}`;
  return page(`${v.title} ${v.number ?? ''}`, css, `${sample(v)}<div class="hd"><div>${logo(v, '14mm')}<b>${escapeHtml(v.centerName)}</b></div><div class="meta">№ ${escapeHtml(v.number ?? '—')} · ${escapeHtml(v.issueDate)}</div></div><h1>${escapeHtml(v.title)}</h1>${paragraphs(v.body)}<div class="foot"><div>${v.directorName ? `Direktor: ${escapeHtml(v.directorName)}` : ''}${v.options.footer ? `<div class="meta">${escapeHtml(v.options.footer)}</div>` : ''}</div>${qr(v, '22mm')}</div>`);
}

function idCardHtml(v: DocView): string {
  const css = `${baseCss(v.options.accent)}@page{size:86mm 54mm;margin:0}body{width:86mm;height:54mm;padding:3mm 4mm;overflow:hidden;font-size:11px;line-height:1.3}
.top{display:flex;align-items:center;gap:2mm;border-bottom:2px solid ${v.options.accent};padding-bottom:1.5mm}.cn{font-size:12px;font-weight:700}.ttl{font-size:8px;letter-spacing:.1em;color:#555}
.row{display:flex;justify-content:space-between;align-items:flex-end;margin-top:2mm}.nm{font-size:14px;font-weight:700;word-break:break-word}.m{font-family:"Courier New",monospace;font-weight:700}.sm{font-size:9px;color:#444}`;
  const c = v.card;
  return page(`${v.title} — ${v.holderName}`, css, `${sample(v)}<div class="top">${logo(v, '9mm')}<div><div class="cn">${escapeHtml(v.centerName)}</div><div class="ttl">${escapeHtml(v.title)}</div></div></div>
<div class="row"><div><div class="nm">${escapeHtml(v.holderName)}</div>${c?.studentCode ? `<div>ID: <span class="m">${escapeHtml(c.studentCode)}</span></div>` : ''}${c?.groupName ? `<div class="sm">Guruh: ${escapeHtml(c.groupName)}</div>` : ''}${c?.validUntil ? `<div class="sm">Amal qiladi: ${escapeHtml(c.validUntil)}</div>` : ''}<div class="sm">№ ${escapeHtml(v.number ?? '—')}</div></div>${qr(v, '20mm')}</div>`);
}

function parentLoginHtml(v: DocView): string {
  const l = v.loginCard;
  const css = `${baseCss(v.options.accent)}@page{size:90mm 58mm;margin:0}body{width:90mm;height:58mm;padding:4mm 5mm;overflow:hidden;font-size:11px;line-height:1.35}
.cn{font-size:13px;font-weight:700}.ttl{font-size:9px;letter-spacing:.08em;color:#444;margin-bottom:1.5mm}.nm{font-size:14px;font-weight:700;margin:1.5mm 0 1mm;word-break:break-word}
table{width:100%;border-collapse:collapse}td{padding:1px 0;vertical-align:top}td.l{color:#444;width:18mm;white-space:nowrap}td.v{font-weight:700;word-break:break-all;font-family:"Courier New",monospace;font-size:12px}.note{margin-top:1.5mm;font-size:8.5px;color:#444}`;
  return page(`${v.title} — ${v.holderName}`, css, `<div class="cn">${escapeHtml(v.centerName)}</div><div class="ttl">${escapeHtml(v.title)}</div><div class="nm">${escapeHtml(v.holderName)}</div>
<table><tr><td class="l">Login</td><td class="v">${escapeHtml(l?.login ?? '—')}</td></tr><tr><td class="l">Parol</td><td class="v">${escapeHtml(l?.password ?? '—')}</td></tr><tr><td class="l">Sahifa</td><td class="v" style="font-family:Arial;font-size:10px">${escapeHtml(l?.loginUrl ?? '')}</td></tr></table>
<div class="note">Parolni hech kimga bermang. Kirgandan so'ng Sozlamalar bo'limida o'zgartiring.</div>`);
}

function sheetHtml(v: DocView): string {
  const s = v.sheet;
  const a4 = v.options.paper === 'A4';
  const days = s?.days ?? [];
  const css = `${baseCss(v.options.accent)}@page{size:${v.options.paper} landscape;margin:8mm}body{font-size:${a4 ? '11px' : '9px'}}
h1{font-size:${a4 ? '16px' : '13px'};margin:0 0 2mm}.meta{color:#555;margin-bottom:3mm}table{width:100%;border-collapse:collapse}th,td{border:1px solid #444;padding:${a4 ? '2px 4px' : '1px 3px'};text-align:center}td.n{text-align:left;white-space:nowrap}th.d{width:${a4 ? '8mm' : '6mm'}}`;
  const head = `<tr><th>№</th><th>O'quvchi</th>${days.map((d) => `<th class="d">${escapeHtml(d)}</th>`).join('')}</tr>`;
  const rows = (s?.students ?? []).map((n, i) => `<tr><td>${i + 1}</td><td class="n">${escapeHtml(n)}</td>${days.map(() => '<td></td>').join('')}</tr>`).join('');
  return page(`${v.title} ${s?.groupName ?? ''}`, css, `${sample(v)}<div style="display:flex;gap:3mm;align-items:center">${logo(v, '10mm')}<div><h1>${escapeHtml(v.title)} — ${escapeHtml(s?.groupName ?? '')}</h1><div class="meta">${escapeHtml(v.centerName)} · ${escapeHtml(s?.month ?? '')} · № ${escapeHtml(v.number ?? '—')}</div></div></div><table>${head}${rows}</table>`);
}

export function buildDocumentHtml(v: DocView): string {
  switch (v.kind) {
    case 'CERTIFICATE': case 'DIPLOMA': return certificateHtml(v, true);
    case 'OFFER': return offerHtml(v);
    case 'STUDENT_ID_CARD': return idCardHtml(v);
    case 'PARENT_LOGIN_CARD': return parentLoginHtml(v);
    case 'ATTENDANCE_SHEET': return sheetHtml(v);
  }
}

/** Oyning kunlari: ["1","2",…,"31"] (davomat varag'i ustunlari). month = YYYY-MM */
export function monthDays(month: string): string[] {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return [];
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return [];
  const n = new Date(Date.UTC(Number(m[1]), mo, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => String(i + 1));
}
