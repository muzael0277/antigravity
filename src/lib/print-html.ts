/**
 * HTML hujjatni ko'rinmas iframe ichida chop etadi (brauzer chop etish oynasi ochiladi).
 * Chrome `--kiosk-printing` bilan ochilgan bo'lsa, dialogsiz to'g'ridan-to'g'ri asosiy printerga chiqadi.
 * Faqat brauzerda ishlaydi. Chek (80 mm), kirish kartasi va shartnoma (A4) uchun umumiy.
 */
export function printHtml(html: string, size: { widthMm: number; heightMm: number } = { widthMm: 80, heightMm: 200 }): Promise<void> {
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.tabIndex = -1;
    iframe.style.cssText = `position:fixed;left:-10000px;top:0;width:${size.widthMm}mm;height:${size.heightMm}mm;border:0`;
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
