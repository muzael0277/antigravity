// To'lov cheki (Xprinter va boshqa 80mm termoprinterlar uchun).
// Bu fayl sof funksiyalardan iborat: brauzerda ham, serverda ham, testda ham ishlaydi.

export interface ReceiptSnapshot {
  centerName: string;
  centerPhone?: string | null;
  centerAddress?: string | null;
  branchName?: string | null;
  studentName: string;
  studentPhone?: string | null;
  amount: number;
  discount: number;
  method: string; // CASH | CARD | PAYME | CLICK | TRANSFER
  forMonth: string; // YYYY-MM
  paidAt: string; // ISO
  cashierName?: string | null;
  notes?: string | null;
}

export interface ReceiptView {
  number: number;
  data: ReceiptSnapshot;
  /** Avval chop etilgan bo'lsa "NUSXA" yoziladi */
  copy?: boolean;
  /** Keyinchalik qaytarilgan summa (to'lov tarixidan) */
  refundedAmount?: number;
  /** To'lov keyin o'chirilgan bo'lsa */
  paymentDeleted?: boolean;
}

export const METHOD_LABELS_UZ: Record<string, string> = {
  CASH: 'Naqd',
  CARD: 'Karta',
  PAYME: 'Payme',
  CLICK: 'Click',
  TRANSFER: "O'tkazma",
};

const MONTHS_UZ = [
  'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun',
  'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr',
];

export function formatReceiptNumber(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(6, '0');
}

/** 1250000 -> "1 250 000" (printer shriftida ingichka bo'shliq chiqmasligi uchun oddiy bo'shliq) */
export function formatMoneyPlain(n: number): string {
  const sign = n < 0 ? '-' : '';
  const digits = String(Math.abs(Math.round(n)));
  return sign + digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** ISO vaqtni Toshkent vaqtida (UTC+5) "15.12.2026 20:14" ko'rinishida beradi */
export function formatTashkentDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const t = new Date(d.getTime() + 5 * 60 * 60 * 1000);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${p(t.getUTCDate())}.${p(t.getUTCMonth() + 1)}.${t.getUTCFullYear()} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`;
}

/** "2026-12" -> "Dekabr 2026" */
export function formatMonthUz(month: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return month;
  const idx = Number(m[2]) - 1;
  return idx >= 0 && idx < 12 ? `${MONTHS_UZ[idx]} ${m[1]}` : month;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Telefonni chekda qisman yashiradi: +998 90 *** ** 67 */
export function maskPhone(phone?: string | null): string {
  if (!phone) return '';
  const d = phone.replace(/\D/g, '');
  if (d.length < 7) return '';
  const code = d.length > 9 ? `+${d.slice(0, d.length - 9)} ` : '';
  return `${code}${d.slice(-9, -7)} *** ** ${d.slice(-2)}`;
}

function row(label: string, value: string, bold = false): string {
  const v = bold ? `<b>${escapeHtml(value)}</b>` : escapeHtml(value);
  return `<tr><td class="l">${escapeHtml(label)}</td><td class="r">${v}</td></tr>`;
}

/** 80mm termoprinter uchun to'liq HTML hujjat (iframe ichida chop etiladi) */
export function buildReceiptHtml(view: ReceiptView): string {
  const d = view.data;
  const paid = d.amount;
  const lines: string[] = [];
  lines.push(`<div class="c big">${escapeHtml(d.centerName)}</div>`);
  if (d.branchName) lines.push(`<div class="c">${escapeHtml(d.branchName)}</div>`);
  if (d.centerAddress) lines.push(`<div class="c sm">${escapeHtml(d.centerAddress)}</div>`);
  if (d.centerPhone) lines.push(`<div class="c sm">Tel: ${escapeHtml(d.centerPhone)}</div>`);
  lines.push('<div class="hr"></div>');
  lines.push(`<div class="c b">TO'LOV CHEKI № ${formatReceiptNumber(view.number)}</div>`);
  if (view.copy) lines.push('<div class="c b">NUSXA</div>');
  lines.push(`<div class="c sm">${escapeHtml(formatTashkentDateTime(d.paidAt))}</div>`);
  lines.push('<div class="hr"></div>');
  lines.push('<table>');
  lines.push(row("O'quvchi", d.studentName));
  const phone = maskPhone(d.studentPhone);
  if (phone) lines.push(row('Telefon', phone));
  lines.push(row('Oy', formatMonthUz(d.forMonth)));
  lines.push(row("To'lov usuli", METHOD_LABELS_UZ[d.method] ?? d.method));
  if (d.discount > 0) lines.push(row('Chegirma', `${formatMoneyPlain(d.discount)} so'm`));
  lines.push('</table>');
  lines.push('<div class="hr"></div>');
  lines.push('<table>');
  lines.push(row("TO'LANDI", `${formatMoneyPlain(paid)} so'm`, true));
  if (view.refundedAmount && view.refundedAmount > 0) {
    lines.push(row('Qaytarilgan', `-${formatMoneyPlain(view.refundedAmount)} so'm`));
  }
  lines.push('</table>');
  if (view.paymentDeleted) lines.push('<div class="c b">TO\'LOV BEKOR QILINGAN</div>');
  if (d.notes) lines.push(`<div class="sm">Izoh: ${escapeHtml(d.notes)}</div>`);
  lines.push('<div class="hr"></div>');
  if (d.cashierName) lines.push(`<div class="sm">Qabul qildi: ${escapeHtml(d.cashierName)}</div>`);
  lines.push('<div class="c" style="margin-top:6px">Rahmat!</div>');
  lines.push('<div class="feed"></div>');

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Chek ${formatReceiptNumber(view.number)}</title><style>
@page{size:80mm auto;margin:0}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#fff;color:#000}
body{width:72mm;padding:2mm 3mm;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.3}
.c{text-align:center}.b{font-weight:700}.big{font-size:15px;font-weight:700}.sm{font-size:11px}
.hr{border-top:1px dashed #000;margin:5px 0}
table{width:100%;border-collapse:collapse}
td{padding:1px 0;vertical-align:top}
td.r{text-align:right;padding-left:6px;white-space:nowrap}
.feed{height:12mm}
</style></head><body>${lines.join('')}</body></html>`;
}

/** Bazadagi eng katta raqamdan keyingisi */
export function nextReceiptNumber(currentMax: number | null | undefined): number {
  return (currentMax && currentMax > 0 ? Math.floor(currentMax) : 0) + 1;
}
