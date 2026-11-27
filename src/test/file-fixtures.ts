// Cleave: attachment fixtures. Not real documents: just the bytes the checks in
// src/file-format.ts look at (a PDF header, ZIP entry names), padded with seeded
// noise so a failing case can be replayed.
// SPDX-License-Identifier: Apache-2.0
import { rng } from './harness.js';

export const ascii = (s: string): Uint8Array => Uint8Array.from(s, (ch) => ch.charCodeAt(0));

/** `n` bytes of seeded noise that start with `head` and hold each of `inside`, spaced out. */
export function fixture(n: number, seed: number, head: string, ...inside: string[]): Uint8Array {
  const rand = rng(seed);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.floor(rand() * 256);
  out.set(ascii(head), 0);
  let at = head.length + 64;
  for (const s of inside) {
    out.set(ascii(s), at);
    at += s.length + 64;
  }
  if (at > n) throw new Error(`fixture of ${n} bytes is too small for its markers`);
  return out;
}

/** A PDF as far as the checks go: "%PDF-1.4", a body, "%%EOF". */
export function pdfBytes(n = 20_000, seed = 1): Uint8Array {
  const b = fixture(n, seed, '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  b.set(ascii('\n%%EOF\n'), n - 7);
  return b;
}

const ZIP = 'PK\x03\x04\x14\x00\x06\x00';

/** A Word file as far as the checks go: a ZIP whose entry names include word/document.xml. */
export const docxBytes = (n = 20_000, seed = 2, ...extra: string[]): Uint8Array =>
  fixture(n, seed, ZIP, '[Content_Types].xml', '_rels/.rels', 'word/document.xml', ...extra);

/** A Word file with macros (a .docm renamed .docx). */
export const docmBytes = (n = 20_000): Uint8Array => docxBytes(n, 6, 'word/vbaProject.bin');

/** A ZIP that is not a Word file: an Excel workbook. */
export const xlsxBytes = (n = 20_000): Uint8Array => fixture(n, 5, ZIP, '[Content_Types].xml', 'xl/workbook.xml');

export const pngBytes = (n = 20_000): Uint8Array => fixture(n, 3, '\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR');

export const exeBytes = (n = 20_000): Uint8Array => fixture(n, 4, 'MZ\x90\x00\x03\x00\x00\x00');

export const hexBytes = (h: string): Uint8Array => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));

/** Byte-for-byte equality that stays fast on 2 MiB arrays. */
export const sameBytes = (x: Uint8Array, y: Uint8Array): boolean =>
  Buffer.from(x.buffer, x.byteOffset, x.byteLength).equals(Buffer.from(y.buffer, y.byteOffset, y.byteLength));
