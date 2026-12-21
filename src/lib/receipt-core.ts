// To'lov cheki (Xprinter va boshqa 80mm termoprinterlar uchun).
// Bu fayl sof funksiyalardan iborat: brauzerda ham, serverda ham, testda ham ishlaydi.
import { formatMoney } from './money-input.ts';
import { METHOD_LABELS, creditsTuition, methodDisplay, purposeDisplay } from './payment-methods.ts';

/** Bo'lingan to'lovning bitta qatori (usul + maqsad + summa) */
export interface ReceiptLine {
  amount: number;
  method: string;
  methodLabel?: string | null;
  purpose?: string | null;
  groupName?: string | null;
}

/** Qaytarish chekida: qaysi to'lovdan, qancha qaytarildi */
export interface ReceiptRefundInfo {
  reason?: string | null;
  /** Asl to'lov cheki raqami (bo'lsa) */
  originalNumber?: number | null;
  /** Asl to'lovning naqd summasi */
  originalAmount: number;
}

export interface ReceiptSnapshot {
  centerName: string;
  centerPhone?: string | null;
  centerAddress?: string | null;
  branchName?: string | null;
  studentName: string;
  studentPhone?: string | null;
  /** To'lov cheki: to'langan jami summa. Qaytarish cheki: qaytarilgan summa. */
  amount: number;
  discount: number;
  method: string; // CASH | CARD | UZUM | PAYME | CLICK | TRANSFER | OTHER
  forMonth: string; // YYYY-MM
  /** To'lov vaqti (qaytarish chekida — qaytarish vaqti) */
  paidAt: string; // ISO
  cashierName?: string | null;
  notes?: string | null;
  /** Eski cheklarda yo'q: to'lov cheki hisoblanadi */
  kind?: 'PAYMENT' | 'REFUND';
  /** method = OTHER bo'lsa, foydalanuvchi yozgan usul nomi */
  methodLabel?: string | null;
  purpose?: string | null;
  /** Bo'lingan to'lov: har bir usul/maqsad alohida qator (amount = hammasining yig'indisi) */
  lines?: ReceiptLine[];
  /** Faqat qaytarish chekida */
  refund?: ReceiptRefundInfo;
}

export interface ReceiptView {
  number: number;
  data: ReceiptSnapshot;
  /** Avval chop etilgan bo'lsa "NUSXA" yoziladi */
  copy?: boolean;
  /** Keyinchalik qaytarilgan summa (to'lov tarixidan) */
  refundedAmount?: number;
  /** To'lov keyin o'chirilgan bo'lsa (eski qattiq o'chirish) */
  paymentDeleted?: boolean;
  /** To'lov keyin bekor qilingan bo'lsa (yozuv saqlanadi, kirimga kirmaydi) */
  voided?: boolean;
  /** Qog'oz: standart 80 mm (termoprinter). 58 mm, A5, A4 ham qo'llanadi */
  paper?: ReceiptPaper;
}

export type ReceiptPaper = '58' | '80' | 'A5' | 'A4';

/** Chek uchun `@page` va `body` kengligi */
export function receiptPaperCss(paper: ReceiptPaper = '80'): string {
  switch (paper) {
    case '58': return '@page{size:58mm auto;margin:0}body{width:52mm;padding:2mm 3mm;font-size:11px}';
    case 'A5': return '@page{size:A5;margin:10mm}body{width:auto;padding:0;font-size:14px}';
    case 'A4': return '@page{size:A4;margin:15mm}body{width:auto;padding:0;font-size:15px}';
    default: return '@page{size:80mm auto;margin:0}body{width:72mm;padding:2mm 3mm;font-size:12px}';
  }
}

/** Yagona katalogdan (payment-methods.ts); eski nomi saqlangan — boshqa fayllar import qiladi */
export const METHOD_LABELS_UZ: Record<string, string> = METHOD_LABELS;

const MONTHS_UZ = [
  'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun',
  'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr',
];

export function formatReceiptNumber(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(6, '0');
}

/** 1250000 -> "1 250 000" (printer shriftida ingichka bo'shliq chiqmasligi uchun oddiy bo'shliq). Yagona manba: money-input.ts */
export const formatMoneyPlain = formatMoney;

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
/** Bo'lingan to'lov qatori yorlig'i: "Karta (Kitob va materiallar) — Ingliz tili A1" */
function lineLabel(l: ReceiptLine): string {
  let s = methodDisplay(l.method, l.methodLabel);
  if (l.purpose && !creditsTuition(l.purpose)) s += ` (${purposeDisplay(l.purpose)})`;
  if (l.groupName) s += ` — ${l.groupName}`;
  return s;
}

export function buildReceiptHtml(view: ReceiptView): string {
  const d = view.data;
  const isRefund = d.kind === 'REFUND';
  const paid = d.amount;
  const lines: string[] = [];
  lines.push(`<div class="c big">${escapeHtml(d.centerName)}</div>`);
  if (d.branchName) lines.push(`<div class="c">${escapeHtml(d.branchName)}</div>`);
  if (d.centerAddress) lines.push(`<div class="c sm">${escapeHtml(d.centerAddress)}</div>`);
  if (d.centerPhone) lines.push(`<div class="c sm">Tel: ${escapeHtml(d.centerPhone)}</div>`);
  lines.push('<div class="hr"></div>');
  lines.push(
    `<div class="c b">${isRefund ? 'QAYTARISH CHEKI' : "TO'LOV CHEKI"} № ${formatReceiptNumber(view.number)}</div>`
  );
  if (view.copy) lines.push('<div class="c b">NUSXA</div>');
  lines.push(`<div class="c sm">${escapeHtml(formatTashkentDateTime(d.paidAt))}</div>`);
  lines.push('<div class="hr"></div>');
  lines.push('<table>');
  lines.push(row("O'quvchi", d.studentName));
  const phone = maskPhone(d.studentPhone);
  if (phone) lines.push(row('Telefon', phone));
  lines.push(row(isRefund ? "To'lov oyi" : 'Oy', formatMonthUz(d.forMonth)));
  if (isRefund) {
    lines.push(row('Qaytarish usuli', methodDisplay(d.method, d.methodLabel)));
    if (d.refund) {
      lines.push(row("Asl to'lov", `${formatMoneyPlain(d.refund.originalAmount)} so'm`));
      if (d.refund.originalNumber) lines.push(row("Asl chek №", formatReceiptNumber(d.refund.originalNumber)));
    }
  } else if (d.lines && d.lines.length > 1) {
    // Bo'lingan to'lov: har bir usul/maqsad o'z summasi bilan
    for (const l of d.lines) lines.push(row(lineLabel(l), `${formatMoneyPlain(l.amount)} so'm`));
  } else {
    lines.push(row("To'lov usuli", methodDisplay(d.method, d.methodLabel)));
    if (d.purpose && !creditsTuition(d.purpose)) lines.push(row('Maqsad', purposeDisplay(d.purpose)));
    const group = d.lines?.[0]?.groupName;
    if (group) lines.push(row('Guruh', group));
  }
  if (!isRefund && d.discount > 0) lines.push(row('Chegirma', `${formatMoneyPlain(d.discount)} so'm`));
  lines.push('</table>');
  lines.push('<div class="hr"></div>');
  lines.push('<table>');
  if (isRefund) {
    lines.push(row('QAYTARILDI', `-${formatMoneyPlain(paid)} so'm`, true));
  } else {
    lines.push(row("TO'LANDI", `${formatMoneyPlain(paid)} so'm`, true));
    if (view.refundedAmount && view.refundedAmount > 0) {
      lines.push(row('Qaytarilgan', `-${formatMoneyPlain(view.refundedAmount)} so'm`));
    }
  }
  lines.push('</table>');
  if (view.paymentDeleted || view.voided) lines.push('<div class="c b">TO\'LOV BEKOR QILINGAN</div>');
  if (isRefund && d.refund?.reason) lines.push(`<div class="sm">Sabab: ${escapeHtml(d.refund.reason)}</div>`);
  if (d.notes) lines.push(`<div class="sm">Izoh: ${escapeHtml(d.notes)}</div>`);
  lines.push('<div class="hr"></div>');
  if (d.cashierName) {
    lines.push(`<div class="sm">${isRefund ? 'Qaytardi' : 'Qabul qildi'}: ${escapeHtml(d.cashierName)}</div>`);
  }
  lines.push(`<div class="c" style="margin-top:6px">${isRefund ? 'Chek saqlab qo\'yilsin' : 'Rahmat!'}</div>`);
  lines.push('<div class="feed"></div>');

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Chek ${formatReceiptNumber(view.number)}</title><style>
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#fff;color:#000}
body{font-family:Arial,Helvetica,sans-serif;line-height:1.3}
${receiptPaperCss(view.paper)}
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
