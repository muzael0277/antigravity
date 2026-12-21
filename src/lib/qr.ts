import qrcode from 'qrcode-generator';

/** Matndan QR kodni SVG satr sifatida yasaydi (brauzerda ham, serverda ham). Matnda shaxsiy ma'lumot bo'lmasin: faqat nusxa kodi. */
export function qrSvg(text: string, cellSize = 4): string {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize, margin: 2, scalable: true });
}
