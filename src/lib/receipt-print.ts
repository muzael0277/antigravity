import { buildReceiptHtml, type ReceiptSnapshot } from '@/lib/receipt-core';

export interface PrintableReceipt {
  id: string;
  number: number;
  data: ReceiptSnapshot;
  printCount: number;
  refundedAmount: number;
  paymentDeleted: boolean;
  /** To'lov bekor qilingan (yozuv saqlanadi): chekda banner chiqadi */
  voided?: boolean;
}

const AUTO_KEY = 'lxcrm.autoReceipt';

/** Avto chek shu kompyuter uchun saqlanadi (printer faqat kassa kompyuterida bo'ladi) */
export function getAutoReceipt(): boolean {
  if (typeof window === 'undefined') return true;
  return window.localStorage.getItem(AUTO_KEY) !== '0';
}

export function setAutoReceipt(on: boolean) {
  window.localStorage.setItem(AUTO_KEY, on ? '1' : '0');
}

/**
 * Chekni ko'rinmas iframe ichida chop etadi. Chrome --kiosk-printing bilan ochilgan
 * bo'lsa, dialogsiz to'g'ridan-to'g'ri asosiy printerga (Xprinter) chiqadi.
 */
function printHtml(html: string): Promise<void> {
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.tabIndex = -1;
    iframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:80mm;height:200mm;border:0';
    document.body.appendChild(iframe);
    const win = iframe.contentWindow;
    const doc = iframe.contentDocument;
    if (!win || !doc) {
      iframe.remove();
      resolve();
      return;
    }
    doc.open();
    doc.write(html);
    doc.close();
    const done = () => {
      setTimeout(() => iframe.remove(), 1000);
      resolve();
    };
    setTimeout(() => {
      try {
        win.focus();
        win.print();
      } finally {
        done();
      }
    }, 300);
  });
}

export async function printReceipt(r: PrintableReceipt): Promise<void> {
  await printHtml(
    buildReceiptHtml({
      number: r.number,
      data: r.data,
      copy: r.printCount > 0,
      refundedAmount: r.refundedAmount,
      paymentDeleted: r.paymentDeleted,
      voided: r.voided,
    })
  );
  await fetch(`/api/receipts/${r.id}`, { method: 'POST' }).catch(() => undefined);
}

/** Qaytarish bo'yicha chekni olib (kerak bo'lsa yaratib) chop etadi */
export async function printReceiptForRefund(refundId: string): Promise<string | null> {
  const res = await fetch('/api/receipts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refundId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.receipt) return data.error || "Qaytarish chekini chiqarib bo'lmadi";
  await printReceipt(data.receipt);
  return null;
}

/** To'lov bo'yicha chekni olib (kerak bo'lsa yaratib) chop etadi */
export async function printReceiptForPayment(paymentId: string): Promise<string | null> {
  const res = await fetch('/api/receipts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.receipt) return data.error || "Chekni chiqarib bo'lmadi";
  await printReceipt(data.receipt);
  return null;
}

export async function printReceiptById(id: string): Promise<string | null> {
  const res = await fetch(`/api/receipts/${id}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.receipt) return data.error || 'Chek topilmadi';
  await printReceipt(data.receipt);
  return null;
}
