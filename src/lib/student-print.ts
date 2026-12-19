/**
 * O'quvchi hujjatlarini chop etish uchun HTML (sof funksiyalar, DB va brauzersiz): kirish kartasi va shartnoma.
 * Hamma dinamik qiymat `escapeHtml` dan o'tadi. Chop etish — `print-html.ts`. Testlar: student-print.test.ts.
 */
import { escapeHtml } from './receipt-core.ts';

export interface LoginCardView {
  centerName: string;
  fullName: string;
  studentCode: string | null;
  phone: string | null;
  email: string | null;
  /** Yangi bir martalik parol. null bo'lsa karta parolsiz ("faqat login") chop etiladi */
  password: string | null;
  loginUrl: string;
}

/** Kirish kartasining o'lchami (mm): vizitka kattaligida */
export const LOGIN_CARD_SIZE = { widthMm: 90, heightMm: 58 } as const;
/** Shartnoma (A4) uchun chop etish oynasi o'lchami (mm) */
export const A4_SIZE = { widthMm: 210, heightMm: 297 } as const;

const row = (label: string, value: string, mono = false) =>
  `<tr><td class="l">${escapeHtml(label)}</td><td class="v${mono ? ' m' : ''}">${escapeHtml(value)}</td></tr>`;

export function buildLoginCardHtml(v: LoginCardView): string {
  const rows: string[] = [];
  if (v.studentCode) rows.push(row("O'quvchi ID", v.studentCode, true));
  const logins = [v.phone, v.email].filter((x): x is string => !!x);
  rows.push(row('Login', logins.length > 0 ? logins.join(' yoki ') : '—', true));
  rows.push(row('Parol', v.password ?? '(avval berilgan parol)', true));
  rows.push(row('Sahifa', v.loginUrl));
  const note = v.password
    ? "Parolni hech kimga bermang. Kirgandan so'ng Sozlamalar bo'limida o'zgartiring."
    : "Parolni unutgan bo'lsangiz, markaz xodimiga murojaat qiling.";
  return `<!DOCTYPE html><html lang="uz"><head><meta charset="utf-8"><title>Kirish kartasi — ${escapeHtml(v.fullName)}</title><style>
@page{size:${LOGIN_CARD_SIZE.widthMm}mm ${LOGIN_CARD_SIZE.heightMm}mm;margin:0}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#fff;color:#000}
body{width:${LOGIN_CARD_SIZE.widthMm}mm;height:${LOGIN_CARD_SIZE.heightMm}mm;padding:4mm 5mm;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.35;overflow:hidden}
.center{font-size:13px;font-weight:700}
.title{font-size:9px;letter-spacing:.08em;text-transform:uppercase;color:#444;margin-bottom:1.5mm}
.name{font-size:14px;font-weight:700;margin:1.5mm 0 1mm;word-break:break-word}
table{width:100%;border-collapse:collapse}
td{padding:1px 0;vertical-align:top}
td.l{color:#444;width:20mm;white-space:nowrap}
td.v{font-weight:700;word-break:break-all}
td.m{font-family:"Courier New",monospace;font-size:12px}
.note{margin-top:1.5mm;font-size:8.5px;color:#444}
</style></head><body>
<div class="center">${escapeHtml(v.centerName)}</div>
<div class="title">Kirish kartasi</div>
<div class="name">${escapeHtml(v.fullName)}</div>
<table>${rows.join('')}</table>
<div class="note">${escapeHtml(note)}</div>
</body></html>`;
}

export interface ContractPrintView {
  centerName: string;
  title: string;
  /** Shartnoma raqami (SH-2026-0001); qoralama bo'lsa null */
  number: string | null;
  text: string;
}

/** A4 shartnoma: matn qatorlari saqlanadi (white-space: pre-wrap), sahifa chetlari 18 mm */
export function buildContractHtml(v: ContractPrintView): string {
  const heading = v.number ? `${v.title} № ${v.number}` : v.title;
  return `<!DOCTYPE html><html lang="uz"><head><meta charset="utf-8"><title>${escapeHtml(heading)}</title><style>
@page{size:A4;margin:18mm}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#fff;color:#000}
body{font-family:"Times New Roman",Times,serif;font-size:12pt;line-height:1.45}
.center{text-align:center;font-weight:700;font-size:11pt;margin-bottom:4mm}
.text{white-space:pre-wrap;word-wrap:break-word}
</style></head><body>
<div class="center">${escapeHtml(v.centerName)}</div>
<div class="text">${escapeHtml(v.text)}</div>
</body></html>`;
}
