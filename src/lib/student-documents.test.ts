import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DOCUMENT_KINDS,
  UPLOAD_KINDS,
  documentExtensionMatches,
  fileExtension,
  isUploadKind,
  parseDocumentTitle,
  safeFileName,
  sniffDocumentMime,
} from './student-documents.ts';

const pad = (...v: number[]) => Uint8Array.from([...v, ...new Array(Math.max(0, 16 - v.length)).fill(0)]);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

test('sniffDocumentMime: PDF, DOCX, DOC va rasmlar aniqlanadi', () => {
  assert.equal(sniffDocumentMime(Uint8Array.from(ascii('%PDF-1.7 .....'))), 'application/pdf');
  assert.equal(
    sniffDocumentMime(pad(0x50, 0x4b, 0x03, 0x04)),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  assert.equal(sniffDocumentMime(pad(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)), 'application/msword');
  assert.equal(sniffDocumentMime(pad(0xff, 0xd8, 0xff, 0xe0)), 'image/jpeg');
  assert.equal(sniffDocumentMime(pad(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), 'image/png');
});

test("sniffDocumentMime: boshqa fayllar rad etiladi (HTML, EXE, skript, matn, bo'sh)", () => {
  assert.equal(sniffDocumentMime(Uint8Array.from(ascii('<html><script>alert(1)</script>'))), null);
  assert.equal(sniffDocumentMime(pad(0x4d, 0x5a, 0x90, 0x00)), null); // MZ (exe)
  assert.equal(sniffDocumentMime(Uint8Array.from(ascii('#!/bin/sh\nrm -rf /'))), null);
  assert.equal(sniffDocumentMime(Uint8Array.from(ascii('oddiy matn fayli'))), null);
  assert.equal(sniffDocumentMime(new Uint8Array(0)), null);
  assert.equal(sniffDocumentMime(Uint8Array.from([0x25, 0x50, 0x44])), null);
});

test('documentExtensionMatches: kengaytma mazmunga mos bo‘lishi shart', () => {
  assert.equal(documentExtensionMatches('pasport.pdf', 'application/pdf'), true);
  assert.equal(documentExtensionMatches('FOTO.JPG', 'image/jpeg'), true);
  assert.equal(documentExtensionMatches('foto.jpeg', 'image/jpeg'), true);
  assert.equal(documentExtensionMatches('shartnoma.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'), true);
  assert.equal(documentExtensionMatches('eski.doc', 'application/msword'), true);
  // kengaytma mazmunga mos emas
  assert.equal(documentExtensionMatches('virus.exe', 'application/pdf'), false);
  assert.equal(documentExtensionMatches('arxiv.zip', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'), false);
  assert.equal(documentExtensionMatches('rasm.jpg', 'image/png'), false);
  assert.equal(documentExtensionMatches('kengaytmasiz', 'application/pdf'), false);
  assert.equal(documentExtensionMatches('x.pdf', 'text/html'), false);
});

test('fileExtension', () => {
  assert.equal(fileExtension('a.b.PDF'), 'pdf');
  assert.equal(fileExtension('nuqtasiz'), '');
  assert.equal(fileExtension('uzun.kengaytmaUzun12'), '');
});

test('safeFileName: yo‘l va boshqaruv belgilari olib tashlanadi', () => {
  assert.equal(safeFileName('../../etc/passwd'), 'passwd');
  assert.equal(safeFileName('C:\\Users\\a\\pasport.pdf'), 'pasport.pdf');
  assert.equal(safeFileName('a\u0000b\u0007c.pdf'), 'abc.pdf');
  assert.equal(safeFileName('   '), 'hujjat');
  assert.equal(safeFileName('', 'fayl'), 'fayl');
  assert.equal(safeFileName('x'.repeat(300)).length, 120);
});

test('parseDocumentTitle: bo‘sh bo‘lsa standart nom, noto‘g‘ri bo‘lsa xato', () => {
  assert.deepEqual(parseDocumentTitle(undefined, 'Pasport'), { ok: true, data: 'Pasport' });
  assert.deepEqual(parseDocumentTitle('   ', 'Pasport'), { ok: true, data: 'Pasport' });
  assert.deepEqual(parseDocumentTitle('  Ota   pasporti ', 'x'), { ok: true, data: 'Ota pasporti' });
  assert.equal(parseDocumentTitle(123, 'x').ok, false);
  assert.equal(parseDocumentTitle('a\u0000b', 'x').ok, false);
  assert.equal(parseDocumentTitle('a'.repeat(151), 'x').ok, false);
  assert.equal(parseDocumentTitle('a'.repeat(150), 'x').ok, true);
});

test('turlar: shartnoma faqat tizim orqali yaratiladi, fayl sifatida yuklanmaydi', () => {
  assert.deepEqual([...DOCUMENT_KINDS], ['CONTRACT', 'PASSPORT', 'CERTIFICATE', 'OTHER']);
  assert.deepEqual([...UPLOAD_KINDS], ['PASSPORT', 'CERTIFICATE', 'OTHER']);
  assert.equal(isUploadKind('CONTRACT'), false);
  assert.equal(isUploadKind('PASSPORT'), true);
  assert.equal(isUploadKind(undefined), false);
});
