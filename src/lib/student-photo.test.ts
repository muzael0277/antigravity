import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PHOTO_BYTES, PHOTO_MIMES, sniffImageMime } from './student-photo.ts';

const bytes = (...v: number[]) => Uint8Array.from([...v, ...new Array(Math.max(0, 16 - v.length)).fill(0)]);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

test('sniffImageMime: JPEG, PNG va WEBP aniqlanadi', () => {
  assert.equal(sniffImageMime(bytes(0xff, 0xd8, 0xff, 0xe0)), 'image/jpeg');
  assert.equal(sniffImageMime(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), 'image/png');
  assert.equal(sniffImageMime(bytes(...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WEBP'))), 'image/webp');
});

test("sniffImageMime: rasm bo'lmagan fayllar rad etiladi (HTML, SVG, GIF, PDF, qisqa fayl)", () => {
  assert.equal(sniffImageMime(Uint8Array.from(ascii('<html><script>alert(1)</script>'))), null);
  assert.equal(sniffImageMime(Uint8Array.from(ascii('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))), null);
  assert.equal(sniffImageMime(Uint8Array.from(ascii('GIF89a......'))), null);
  assert.equal(sniffImageMime(Uint8Array.from(ascii('%PDF-1.7 ......'))), null);
  assert.equal(sniffImageMime(Uint8Array.from([0xff, 0xd8, 0xff])), null);
  assert.equal(sniffImageMime(new Uint8Array(0)), null);
  // RIFF, lekin WEBP emas (masalan WAV)
  assert.equal(sniffImageMime(bytes(...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WAVE'))), null);
});

test('chegaralar: 2 MB va uchta tur', () => {
  assert.equal(MAX_PHOTO_BYTES, 2 * 1024 * 1024);
  assert.deepEqual([...PHOTO_MIMES], ['image/jpeg', 'image/png', 'image/webp']);
});
