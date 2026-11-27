// Cleave: sealed attachments. The byte rules (src/file-format.ts), sealing and
// opening (src/file.ts), the v2 note that points at a file (src/note.ts), and
// the file host (ui/api/file.ts) run in-process against a stand-in blob store.
// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { describe, expect, it, vi } from 'vitest';
import * as M from '../cleave.js';
import {
  FILE_ACCEPT,
  FILE_BUCKET,
  FILE_KINDS,
  FILE_MAX,
  FILE_MAX_BUCKETS,
  FILE_OVERHEAD,
  MemoryFileHost,
  NAME_MAX,
  REF_BYTES,
  attachmentProblems,
  blobRef,
  cleanName,
  describeFile,
  httpFileHost,
  openFile,
  sealFile,
  sniffKind,
  toAttachment,
  validBlobLength,
  type FileHost,
  type FileKind,
  type FileRef,
} from '../file.js';
import { NOTE_BYTES, NOTE_LIMITS, NOTE_PLAIN, noteProblems, openNote, sealNote, type Note } from '../note.js';
import { be32 } from './harness.js';
import { expectRejects } from './sim.js';
import { ascii, docmBytes, docxBytes, exeBytes, hexBytes, pdfBytes, pngBytes, sameBytes, xlsxBytes } from './file-fixtures.js';

// ---- the pair crypto, replicated -------------------------------------------
//
// The same HKDF and AES-GCM parameters as src/note.ts and src/file.ts, written
// out again so the tests pin the formats and can play a dishonest client.

type Key = Awaited<ReturnType<typeof crypto.subtle.importKey>>;
const enc = new TextEncoder();
const IV = 12;
const ab = (u: Uint8Array): ArrayBuffer => u.slice().buffer as ArrayBuffer;
const pointBytes = (p: JubjubPoint): Uint8Array => {
  const out = new Uint8Array(64);
  out.set(be32(p.x), 0);
  out.set(be32(p.y), 32);
  return out;
};

/** The key for `author`'s writing in the pair `sk`'s owner shares with `other`. Either side of the pair can derive it. */
async function pairKey(salt: string, sk: bigint, other: JubjubPoint, author: JubjubPoint): Promise<Key> {
  const ikm = await crypto.subtle.importKey('raw', ab(pointBytes(M.pairSecret(sk, other))), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: ab(enc.encode(salt)), info: ab(pointBytes(author)) },
    ikm,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}
const fileKey = (sk: bigint, other: JubjubPoint, author: JubjubPoint) => pairKey('cleave:file:v2', sk, other, author);
const noteKey = (sk: bigint, other: JubjubPoint, author: JubjubPoint) => pairKey('cleave:note:v2', sk, other, author);

async function encrypt(key: Key, pt: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(IV));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ab(iv) }, key, ab(pt)));
  const out = new Uint8Array(IV + ct.length);
  out.set(iv, 0);
  out.set(ct, IV);
  return out;
}
const decrypt = async (key: Key, b: Uint8Array): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ab(b.slice(0, IV)) }, key, ab(b.slice(IV))));

const cellsOf = (b: Uint8Array): Uint8Array[] => Array.from({ length: b.length / 32 }, (_, i) => b.slice(i * 32, i * 32 + 32));
const flat = (cells: readonly Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(cells.length * 32);
  cells.forEach((c, i) => out.set(c, i * 32));
  return out;
};

/** A file plaintext laid out by hand: [version][kind][name length][name][size, 4 bytes][bytes], zero-padded to whole buckets. */
function filePlain(bytes: Uint8Array, h: { version?: number; code?: number; name?: string; size?: number; buckets?: number } = {}): Uint8Array {
  const name = enc.encode(h.name ?? 'forged.pdf');
  const head = 3 + name.length + 4;
  const pt = new Uint8Array((h.buckets ?? Math.ceil((head + bytes.length) / FILE_BUCKET)) * FILE_BUCKET);
  pt[0] = h.version ?? 1;
  pt[1] = h.code ?? FILE_KINDS.pdf.code;
  pt[2] = name.length;
  pt.set(name, 3);
  new DataView(pt.buffer).setUint32(3 + name.length, h.size ?? bytes.length);
  pt.set(bytes.subarray(0, pt.length - head), head);
  return pt;
}

/** A note plaintext in the v1 layout: [1][len][text ≤ 180][len][contact ≤ 40], zero-padded. */
function v1Plain(text: string, contact: string): Uint8Array {
  const t = enc.encode(text);
  const c = enc.encode(contact);
  const out = new Uint8Array(NOTE_PLAIN);
  out[0] = 1;
  out[1] = t.length;
  out.set(t, 2);
  out[2 + t.length] = c.length;
  out.set(c, 3 + t.length);
  return out;
}

/** A note plaintext in the v2 layout: [2][flags][len][text][len][contact] + [kind][KiB, 2 bytes][ref, 16 bytes]. */
function v2Plain(text: string, contact: string, file?: { code: number; kb: number; ref: Uint8Array }): Uint8Array {
  const t = enc.encode(text);
  const c = enc.encode(contact);
  const out = new Uint8Array(NOTE_PLAIN);
  const tail = file ? [file.code, file.kb >> 8, file.kb & 0xff, ...file.ref] : [];
  out.set([2, file ? 1 : 0, t.length, ...t, c.length, ...c, ...tail]);
  return out;
}

const who = () => {
  const id = M.newIdentity();
  return { sk: id.secretKey, pk: id.publicKey };
};
const [a, b, c] = [who(), who(), who()];
const kbOf = (n: number) => Math.ceil(n / 1024);
const refFor = async (blob: Uint8Array, kind: FileKind, kb = 1): Promise<FileRef> => ({ ref: await blobRef(blob), kind, kb });

// ---- which files can be attached --------------------------------------------

describe('which files can be attached', () => {
  it('recognises a PDF and a Word file by their bytes, never by their names', () => {
    expect(sniffKind(pdfBytes())).toBe('pdf');
    expect(sniffKind(docxBytes())).toBe('docx');
    // The name follows the bytes: a PDF called .docx stays a PDF.
    expect(toAttachment('letter.docx', pdfBytes())).toMatchObject({ kind: 'pdf', name: 'letter.docx.pdf' });
    expect(toAttachment('CV.PDF', pdfBytes())).toMatchObject({ kind: 'pdf', name: 'CV.pdf' });
    expect(toAttachment('cv', docxBytes())).toMatchObject({ kind: 'docx', name: 'cv.docx' });
    // The picker offers PDF and Word only, by extension and by type.
    expect(new Set(FILE_ACCEPT.split(','))).toEqual(new Set(Object.values(FILE_KINDS).flatMap((k) => [k.ext, k.mime])));
  });

  it('accepts a file of exactly FILE_MAX bytes, and refuses one byte more or an empty file', () => {
    expect(FILE_MAX).toBe(2 * 1024 * 1024);
    expect(attachmentProblems(pdfBytes(FILE_MAX))).toEqual([]);
    expect(toAttachment('big.pdf', pdfBytes(FILE_MAX)).bytes).toHaveLength(FILE_MAX);
    const over = attachmentProblems(pdfBytes(FILE_MAX + 1));
    expect(over).toHaveLength(1);
    expect(over[0]).toMatch(/The limit is 2 MB\.$/);
    expect(() => toAttachment('big.pdf', pdfBytes(FILE_MAX + 1))).toThrow('The limit is 2 MB.');
    expect(attachmentProblems(new Uint8Array(0))).toEqual(['That file is empty.']);
    expect(() => toAttachment('empty.pdf', new Uint8Array(0))).toThrow('That file is empty.');
  });

  it('refuses an image or a program renamed .pdf, and a ZIP that is not a Word file', () => {
    const only = 'Only PDF and Word (.docx) files can be attached.';
    for (const [name, bytes] of [
      ['photo.pdf', pngBytes()],
      ['setup.pdf', exeBytes()],
      ['budget.docx', xlsxBytes()],
      ['notes.pdf', ascii('Just some text, not a PDF.')],
      ['late-header.pdf', ascii(' %PDF-1.4 the header must come first')],
      ['zip.docx', ascii('PK\x03\x04 word/documentxml is not the entry name')],
    ] as const) {
      expect(attachmentProblems(bytes), name).toEqual([only]);
      expect(sniffKind(bytes), name).toBeUndefined();
      expect(() => toAttachment(name, bytes), name).toThrow(only);
    }
  });

  it('refuses a Word file that carries macros', () => {
    expect(sniffKind(docmBytes())).toBe('docx');
    expect(attachmentProblems(docmBytes())).toEqual(['Word files with macros can’t be attached. Save it as a plain .docx or a PDF.']);
    expect(() => toAttachment('report.docx', docmBytes())).toThrow('macros');
  });

  it('describes a file by its kind and size', () => {
    expect(describeFile({ kind: 'pdf', kb: 312 })).toBe('PDF · 312 KB');
    expect(describeFile({ kind: 'docx', kb: 1 })).toBe('Word · 1 KB');
    expect(describeFile({ kind: 'pdf', kb: 1023 })).toBe('PDF · 1023 KB');
    expect(describeFile({ kind: 'pdf', kb: 1024 })).toBe('PDF · 1.0 MB');
    expect(describeFile({ kind: 'docx', kb: FILE_MAX / 1024 })).toBe('Word · 2.0 MB');
  });
});

// ---- names ------------------------------------------------------------------

describe('attachment names', () => {
  const utf8 = (s: string) => enc.encode(s).length;

  it('drops any path, so a name cannot climb out of a folder', () => {
    expect(cleanName('../../etc/passwd.pdf', 'pdf')).toBe('passwd.pdf');
    expect(cleanName('C:\\Users\\ada\\Desktop\\cv.pdf', 'pdf')).toBe('cv.pdf');
    expect(cleanName('..\\..\\boot.ini', 'pdf')).toBe('boot.ini.pdf');
    expect(cleanName('/home/ada/', 'docx')).toBe('attachment.docx');
  });

  it('strips control characters, reserved characters and bidi overrides', () => {
    expect(cleanName('cv\u0000\u0007\u001b\n\u007f\u0085.pdf', 'pdf')).toBe('cv.pdf');
    expect(cleanName('a<b>c:d"e|f?g*h.pdf', 'pdf')).toBe('abcdefgh.pdf');
    // "invoice" + U+202E + "fdp.exe" displays as "invoiceexe.pdf"; cleaned, it reads as what it is.
    expect(cleanName('invoice\u202efdp.exe', 'pdf')).toBe('invoicefdp.exe.pdf');
    for (let cp = 0x202a; cp <= 0x202e; cp++) expect(cleanName(`a${String.fromCodePoint(cp)}b.pdf`, 'pdf')).toBe('ab.pdf');
    for (let cp = 0x2066; cp <= 0x2069; cp++) expect(cleanName(`a${String.fromCodePoint(cp)}b.pdf`, 'pdf')).toBe('ab.pdf');
  });

  it('keeps the right extension, and adds it when it is missing or wrong', () => {
    expect(cleanName('Resume.PDF', 'pdf')).toBe('Resume.pdf');
    expect(cleanName('resume', 'pdf')).toBe('resume.pdf');
    expect(cleanName('cover letter.docx', 'docx')).toBe('cover letter.docx');
    expect(cleanName('resume.pdf', 'docx')).toBe('resume.pdf.docx');
    expect(cleanName('  spaced name  .pdf ', 'pdf')).toBe('spaced name.pdf');
    expect(cleanName('...hidden.pdf', 'pdf')).toBe('hidden.pdf');
  });

  it('truncates to NAME_MAX UTF-8 bytes on a character boundary', () => {
    for (const ch of ['a', 'é', '€', '🦊']) {
      for (const kind of ['pdf', 'docx'] as const) {
        const ext = FILE_KINDS[kind].ext;
        const out = cleanName(`${ch.repeat(200)}${ext}`, kind);
        const base = out.slice(0, -ext.length);
        expect(out.endsWith(ext)).toBe(true);
        expect(utf8(out)).toBeLessThanOrEqual(NAME_MAX);
        // As many whole characters as fit, never a split one.
        expect(base.replaceAll(ch, '')).toBe('');
        expect(utf8(out) + utf8(ch)).toBeGreaterThan(NAME_MAX);
        expect(new TextDecoder('utf-8', { fatal: true }).decode(enc.encode(out))).toBe(out);
      }
    }
    expect(cleanName(`${'a'.repeat(200)}.pdf`, 'pdf')).toBe(`${'a'.repeat(NAME_MAX - 4)}.pdf`);
  });

  it('falls back to "attachment" when nothing is left', () => {
    for (const name of ['', '   ', '.pdf', '\u202e', '../', '<>?*', '\u0000\u0001']) expect(cleanName(name, 'pdf'), JSON.stringify(name)).toBe('attachment.pdf');
    expect(cleanName('', 'docx')).toBe('attachment.docx');
  });
});

// ---- sealing and opening ----------------------------------------------------

describe('sealed attachments', () => {
  it('a PDF and a Word file open for the counterpart, and the author can reopen their own', async () => {
    for (const [name, bytes, label] of [
      ['Ada Lovelace CV.pdf', pdfBytes(40_000), 'PDF · 40 KB'],
      ['cover letter.docx', docxBytes(25_000), 'Word · 25 KB'],
    ] as const) {
      const att = toAttachment(name, bytes);
      const { blob, file } = await sealFile(a.sk, b.pk, att);
      expect(file).toEqual({ ref: await blobRef(blob), kind: att.kind, kb: kbOf(bytes.length) });
      expect(file.ref).toMatch(/^[0-9a-f]{32}$/);
      expect(describeFile(file)).toBe(label);
      expect(validBlobLength(blob.length)).toBe(true);
      expect(await openFile(b.sk, a.pk, a.pk, blob, file)).toEqual(att);
      expect(await openFile(a.sk, b.pk, a.pk, blob, file)).toEqual(att);
    }
  });

  it('does not open for a third member, or under the wrong author', async () => {
    const { blob, file } = await sealFile(a.sk, b.pk, toAttachment('cv.pdf', pdfBytes()));
    await expectRejects(() => openFile(c.sk, a.pk, a.pk, blob, file), 'opened with your key');
    await expectRejects(() => openFile(c.sk, b.pk, a.pk, blob, file), 'opened with your key');
    await expectRejects(() => openFile(b.sk, a.pk, b.pk, blob, file), 'opened with your key'); // B is not the author
    // A file sealed for one pair does not open in another pair of the same author.
    await expectRejects(() => openFile(a.sk, c.pk, a.pk, blob, file), 'opened with your key');
  });

  it('pins the sealed layout: a fresh IV, then the header, the file and zeros, under the file key', async () => {
    const bytes = pdfBytes(5_000);
    const { blob } = await sealFile(a.sk, b.pk, toAttachment('a.pdf', bytes));
    const pt = await decrypt(await fileKey(b.sk, a.pk, a.pk), blob);
    expect(sameBytes(pt, filePlain(bytes, { name: 'a.pdf' }))).toBe(true);
    // The note key, under its own salt, does not open a file.
    await expect(decrypt(await noteKey(b.sk, a.pk, a.pk), blob)).rejects.toThrow();
  });

  it('seals the same file differently each time', async () => {
    const att = toAttachment('cv.pdf', pdfBytes());
    const [x, y] = [await sealFile(a.sk, b.pk, att), await sealFile(a.sk, b.pk, att)];
    expect(x.file.ref).not.toBe(y.file.ref);
    expect(M.toHex(x.blob.slice(0, IV))).not.toBe(M.toHex(y.blob.slice(0, IV)));
    expect(await openFile(b.sk, a.pk, a.pk, y.blob, y.file)).toEqual(att);
  });

  it('refuses to seal a file whose bytes are not what its kind says, or one that cannot be attached', async () => {
    await expectRejects(() => sealFile(a.sk, b.pk, { name: 'x.docx', kind: 'docx', bytes: pdfBytes() }), 'not what its type says');
    await expectRejects(() => sealFile(a.sk, b.pk, { name: 'x.pdf', kind: 'pdf', bytes: pngBytes() }), 'Only PDF and Word');
    await expectRejects(() => sealFile(a.sk, b.pk, { name: 'x.pdf', kind: 'pdf', bytes: new Uint8Array(0) }), 'empty');
    await expectRejects(() => sealFile(a.sk, b.pk, { name: 'x.pdf', kind: 'pdf', bytes: pdfBytes(FILE_MAX + 1) }), 'The limit is 2 MB');
    await expectRejects(() => sealFile(a.sk, b.pk, { name: 'x.docx', kind: 'docx', bytes: docmBytes() }), 'macros');
  });

  it('cleans the name it seals, and again when it opens', async () => {
    const { blob, file } = await sealFile(a.sk, b.pk, { name: '../../in\u202evoice.pdf', kind: 'pdf', bytes: pdfBytes() });
    expect((await openFile(b.sk, a.pk, a.pk, blob, file)).name).toBe('invoice.pdf');
    // An author who writes the header by hand still can't hand over a raw path or an override.
    const raw = await encrypt(await fileKey(a.sk, b.pk, a.pk), filePlain(pdfBytes(), { name: '../..\\x/\u202egpj.pdf' }));
    expect((await openFile(b.sk, a.pk, a.pk, raw, await refFor(raw, 'pdf'))).name).toBe('gpj.pdf');
  });
});

describe('padding', () => {
  it('a 10 KB and a 100 KB file give blobs of the same length', async () => {
    const small = await sealFile(a.sk, b.pk, toAttachment('a.pdf', pdfBytes(10_000)));
    const large = await sealFile(a.sk, b.pk, toAttachment('b.pdf', pdfBytes(100_000)));
    expect(small.blob.length).toBe(FILE_OVERHEAD + FILE_BUCKET);
    expect(large.blob.length).toBe(small.blob.length);
    expect([small.file.kb, large.file.kb]).toEqual([10, 98]); // the pair sees the size; the host doesn't
  });

  it('starts a new bucket only when the header and file overflow the last one', async () => {
    const head = 3 + 'a.pdf'.length + 4;
    const fits = await sealFile(a.sk, b.pk, toAttachment('a.pdf', pdfBytes(FILE_BUCKET - head)));
    const spills = await sealFile(a.sk, b.pk, toAttachment('a.pdf', pdfBytes(FILE_BUCKET - head + 1)));
    expect(fits.blob.length).toBe(FILE_OVERHEAD + FILE_BUCKET);
    expect(spills.blob.length).toBe(FILE_OVERHEAD + 2 * FILE_BUCKET);
  });

  it('a file of exactly FILE_MAX with the longest name fits in FILE_MAX_BUCKETS, and opens', async () => {
    const bytes = pdfBytes(FILE_MAX, 9);
    const att = toAttachment(`${'n'.repeat(300)}.pdf`, bytes);
    expect(enc.encode(att.name)).toHaveLength(NAME_MAX);
    const { blob, file } = await sealFile(a.sk, b.pk, att);
    expect(blob.length).toBe(FILE_OVERHEAD + FILE_MAX_BUCKETS * FILE_BUCKET);
    expect(validBlobLength(blob.length)).toBe(true);
    expect(file.kb).toBe(FILE_MAX / 1024);
    const opened = await openFile(b.sk, a.pk, a.pk, blob, file);
    expect(opened.name).toBe(att.name);
    expect(sameBytes(opened.bytes, bytes)).toBe(true);
  });

  it('validBlobLength takes only the IV and tag around 1 to FILE_MAX_BUCKETS whole buckets', () => {
    expect(FILE_OVERHEAD).toBe(28);
    const ok = [1, 2, FILE_MAX_BUCKETS].map((n) => FILE_OVERHEAD + n * FILE_BUCKET);
    const bad = [
      0,
      FILE_OVERHEAD, // no body at all
      FILE_BUCKET, // a bucket without IV and tag
      FILE_OVERHEAD + FILE_BUCKET - 1,
      FILE_OVERHEAD + FILE_BUCKET + 1,
      FILE_OVERHEAD + FILE_BUCKET + 16, // a bucket with a tag counted twice
      FILE_OVERHEAD + (FILE_MAX_BUCKETS + 1) * FILE_BUCKET,
      -FILE_BUCKET,
    ];
    for (const n of ok) expect(validBlobLength(n), String(n)).toBe(true);
    for (const n of bad) expect(validBlobLength(n), String(n)).toBe(false);
  });
});

// ---- swaps and damage -------------------------------------------------------

describe('a swapped or damaged file is refused', () => {
  it('the other side of the pair can derive the author’s file key, but cannot pass off another file as the author’s', async () => {
    const host = new MemoryFileHost();
    const cv = toAttachment('cv.pdf', pdfBytes(30_000, 11));
    const { blob, file } = await sealFile(a.sk, b.pk, cv);
    await host.put(blob);

    // B builds a different file under A's key: the key depends only on s and A's public key.
    const other = pdfBytes(30_000, 12);
    const forged = await encrypt(await fileKey(b.sk, a.pk, a.pk), filePlain(other, { name: 'cv.pdf' }));
    // It is a real forgery: under its own ref it opens, as A's.
    const opened = await openFile(a.sk, b.pk, a.pk, forged, await refFor(forged, 'pdf', file.kb));
    expect(sameBytes(opened.bytes, other)).toBe(true);
    // But A's note carries A's ref, so neither side will take it as A's file.
    await expectRejects(() => openFile(b.sk, a.pk, a.pk, forged, file), 'not the one in the note');
    await expectRejects(() => openFile(a.sk, b.pk, a.pk, forged, file), 'not the one in the note');
    // And the host is content-addressed: the forgery lands under its own ref, never A's.
    expect(await host.put(forged)).not.toBe(file.ref);
    expect(sameBytes((await host.get(file.ref))!, blob)).toBe(true);
  });

  it('a host that changes one byte is caught by the ref', async () => {
    const mem = new MemoryFileHost();
    const { blob, file } = await sealFile(a.sk, b.pk, toAttachment('cv.pdf', pdfBytes()));
    await mem.put(blob);
    for (const i of [0, IV - 1, IV, 1000, blob.length - 17, blob.length - 1]) {
      const evil: FileHost = {
        put: (x) => mem.put(x),
        get: async (ref) => {
          const x = await mem.get(ref);
          if (x) x[i] = x[i]! ^ 0x01;
          return x;
        },
      };
      await expectRejects(async () => openFile(b.sk, a.pk, a.pk, (await evil.get(file.ref))!, file), 'not the one in the note');
    }
    // A changed blob under a ref that matches it (say, a note that was never A's) still fails the cipher.
    const changed = blob.slice();
    changed[500] = changed[500]! ^ 0x80;
    await expectRejects(async () => openFile(b.sk, a.pk, a.pk, changed, { ...file, ref: await blobRef(changed) }), 'opened with your key');
  });

  it('checks the size and the ref before it decrypts anything', async () => {
    const { blob, file } = await sealFile(a.sk, b.pk, toAttachment('cv.pdf', pdfBytes()));
    await expectRejects(() => openFile(b.sk, a.pk, a.pk, blob.slice(0, -1), file), 'wrong size');
    await expectRejects(() => openFile(b.sk, a.pk, a.pk, new Uint8Array(0), file), 'wrong size');
    for (const ref of [file.ref.toUpperCase(), file.ref.slice(1), `${file.ref}00`, 'z'.repeat(32), '']) {
      await expectRejects(() => openFile(b.sk, a.pk, a.pk, blob, { ...file, ref }), 'malformed');
    }
    await expectRejects(() => openFile(b.sk, a.pk, a.pk, blob, { ...file, kind: 'docx' }), 'header is malformed');
  });

  it('checks every header field of a file the author wrote by hand', async () => {
    const key = await fileKey(a.sk, b.pk, a.pk);
    const open = async (pt: Uint8Array, kind: FileKind = 'pdf') => {
      const blob = await encrypt(key, pt);
      return openFile(b.sk, a.pk, a.pk, blob, await refFor(blob, kind));
    };
    // The honest layout opens, so each failure below is the field it changes.
    expect((await open(filePlain(pdfBytes()))).name).toBe('forged.pdf');
    await expectRejects(() => open(filePlain(pdfBytes(), { version: 2 })), 'Unknown file format');
    await expectRejects(() => open(filePlain(pdfBytes(), { code: 3 })), 'header is malformed');
    await expectRejects(() => open(filePlain(pdfBytes(), { code: FILE_KINDS.docx.code })), 'header is malformed');
    await expectRejects(() => open(filePlain(pdfBytes(), { name: 'n'.repeat(NAME_MAX + 1) })), 'header is malformed');
    await expectRejects(() => open(filePlain(pdfBytes(), { size: 0 })), 'header is malformed');
    await expectRejects(() => open(filePlain(pdfBytes(), { size: 200_000 })), 'header is malformed'); // past the end
    await expectRejects(() => open(filePlain(pdfBytes(FILE_MAX + 1))), 'header is malformed');
    await expectRejects(() => open(filePlain(pngBytes())), 'not a valid PDF file');
    await expectRejects(() => open(filePlain(xlsxBytes(), { code: FILE_KINDS.docx.code }), 'docx'), 'not a valid Word file');
  });

  it('refuses, on open, a Word file with macros that the author sealed by hand', async () => {
    // sealFile refuses macros, but the reader can't count on the author's client:
    // openFile should apply the same rule to what it hands over.
    const blob = await encrypt(await fileKey(a.sk, b.pk, a.pk), filePlain(docmBytes(), { code: FILE_KINDS.docx.code, name: 'report.docx' }));
    await expectRejects(async () => openFile(b.sk, a.pk, a.pk, blob, await refFor(blob, 'docx')));
  });
});

// ---- notes that carry a file ------------------------------------------------

describe('notes with a file (format v2)', () => {
  const sealed = sealFile(a.sk, b.pk, toAttachment('cv.pdf', pdfBytes(312 * 1024 - 100)));

  it('round-trip a note with a file reference, for the pair only', async () => {
    const { file } = await sealed;
    expect(describeFile(file)).toBe('PDF · 312 KB');
    const note: Note = { text: 'My CV, as promised.', contact: 'a@example.com', file };
    const cells = await sealNote(a.sk, b.pk, note);
    expect(flat(cells)).toHaveLength(NOTE_BYTES);
    expect(await openNote(b.sk, a.pk, a.pk, cells)).toEqual(note);
    expect(await openNote(a.sk, b.pk, a.pk, cells)).toEqual(note);
    await expect(openNote(c.sk, a.pk, a.pk, cells)).rejects.toThrow();
  });

  it('pins the v2 layout byte for byte', async () => {
    const { file } = await sealed;
    for (const note of [
      { text: 'hi', contact: 't.me/a', file },
      { text: 'hi', contact: 't.me/a' },
    ] as Note[]) {
      const pt = await decrypt(await noteKey(b.sk, a.pk, a.pk), flat(await sealNote(a.sk, b.pk, note)));
      const ref = note.file ? { code: FILE_KINDS.pdf.code, kb: 312, ref: hexBytes(file.ref) } : undefined;
      expect(M.toHex(pt)).toBe(M.toHex(v2Plain('hi', 't.me/a', ref)));
    }
  });

  it('accept a note that is only a file', async () => {
    const { file } = await sealed;
    const only: Note = { text: ' ', contact: '', file };
    expect(noteProblems(only)).toEqual([]);
    expect(await openNote(b.sk, a.pk, a.pk, await sealNote(a.sk, b.pk, only))).toEqual({ text: '', contact: '', file });
  });

  it('refuse a malformed file reference', async () => {
    const { file } = await sealed;
    const bad: FileRef[] = [
      { ...file, ref: 'xyz' },
      { ...file, ref: file.ref.toUpperCase() },
      { ...file, ref: file.ref.slice(2) },
      { ...file, ref: `${file.ref}ab` },
      { ...file, kind: 'exe' as FileKind },
      { ...file, kb: 0 },
      { ...file, kb: FILE_MAX / 1024 + 1 },
      { ...file, kb: Number.NaN },
    ];
    for (const f of bad) {
      expect(noteProblems({ text: 'hi', contact: '', file: f }), JSON.stringify(f)).toEqual(['The attachment reference is malformed.']);
      await expectRejects(() => sealNote(a.sk, b.pk, { text: 'hi', contact: '', file: f }), 'The attachment reference is malformed.');
    }
  });

  it('fit 160 bytes of text, a 40-byte contact and a file in one cell, and refuse a byte more', async () => {
    const { file } = await sealed;
    expect(NOTE_LIMITS).toEqual({ text: 160, contact: 40 });
    expect(3 + NOTE_LIMITS.text + 1 + NOTE_LIMITS.contact + 3 + REF_BYTES).toBeLessThanOrEqual(NOTE_PLAIN);
    for (const text of ['t'.repeat(NOTE_LIMITS.text), `${'€'.repeat(53)}x`]) {
      const max: Note = { text, contact: 'c'.repeat(NOTE_LIMITS.contact), file };
      expect(enc.encode(text)).toHaveLength(NOTE_LIMITS.text);
      expect(noteProblems(max)).toEqual([]);
      expect(await openNote(b.sk, a.pk, a.pk, await sealNote(a.sk, b.pk, max))).toEqual(max);
    }
    expect(noteProblems({ text: 't'.repeat(NOTE_LIMITS.text + 1), contact: '', file })).toEqual(['The note is 1 bytes too long.']);
  });

  it('still open v1 notes, including a 180-byte text', async () => {
    const key = await noteKey(a.sk, b.pk, a.pk);
    for (const [text, contact] of [
      ['v'.repeat(180), 'c'.repeat(40)],
      ['Ça marche 👍, 来週話しましょう', 't.me/ünï'],
      ['', 'x@example.com'],
    ]) {
      const cells = cellsOf(await encrypt(key, v1Plain(text!, contact!)));
      expect(cells).toHaveLength(8);
      const note = await openNote(b.sk, a.pk, a.pk, cells);
      expect(note).toEqual({ text, contact });
      expect('file' in note).toBe(false);
    }
  });

  it('drop a malformed file reference from a stored v2 note but keep its words, and refuse an unknown version', async () => {
    const key = await noteKey(a.sk, b.pk, a.pk);
    const ref = hexBytes((await sealed).file.ref);
    const read = async (pt: Uint8Array) => openNote(b.sk, a.pk, a.pk, cellsOf(await encrypt(key, pt)));
    expect(await read(v2Plain('hi', 'x', { code: 1, kb: 5, ref }))).toEqual({ text: 'hi', contact: 'x', file: { ref: M.toHex(ref), kind: 'pdf', kb: 5 } });
    for (const f of [
      { code: 9, kb: 5, ref },
      { code: 0, kb: 5, ref },
      { code: 1, kb: 0, ref },
      { code: 1, kb: FILE_MAX / 1024 + 1, ref },
    ]) {
      const note = await read(v2Plain('hi', 'x', f));
      expect(note, JSON.stringify(f.code)).toEqual({ text: 'hi', contact: 'x' });
      expect('file' in note).toBe(false);
    }
    const v3 = v2Plain('hi', 'x');
    v3[0] = 3;
    await expect(read(v3)).rejects.toThrow('Unknown note format');
  });
});

// ---- hosts ------------------------------------------------------------------

describe('file hosts', () => {
  const sealed = sealFile(a.sk, b.pk, toAttachment('cv.pdf', pdfBytes()));

  it('the in-memory host refuses wrong sizes, keeps and returns copies, and finds nothing under an unknown ref', async () => {
    const host = new MemoryFileHost();
    const { blob, file } = await sealed;
    for (const n of [0, 1, FILE_BUCKET, FILE_OVERHEAD + FILE_BUCKET + 1]) {
      await expectRejects(() => host.put(new Uint8Array(n)), 'wrong size');
    }
    const mine = blob.slice();
    expect(await host.put(mine)).toBe(file.ref);
    mine[0] = mine[0]! ^ 0xff; // changing what was sent changes nothing stored
    const got = (await host.get(file.ref))!;
    expect(sameBytes(got, blob)).toBe(true);
    got[0] = got[0]! ^ 0xff; // nor does changing what came back
    expect(sameBytes((await host.get(file.ref))!, blob)).toBe(true);
    expect(await host.get('0'.repeat(32))).toBeUndefined();
    expect(await host.get(file.ref.toUpperCase())).toBeUndefined();
    expect(await host.get('../../secret')).toBeUndefined();
  });

  /** A fetch that records each request and answers with `reply`. */
  const mockFetch = (reply: (url: string, init?: RequestInit) => Response) => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fn = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return reply(String(input), init);
    }) as typeof fetch;
    return { fn, calls };
  };
  const BASE = 'https://cleave.test/api/file';

  it('the HTTP host posts the raw blob and checks the ref the server answers', async () => {
    const { blob, file } = await sealed;
    const honest = mockFetch(() => Response.json({ ref: file.ref }, { status: 201 }));
    expect(await httpFileHost(BASE, honest.fn).put(blob)).toBe(file.ref);
    const [call] = honest.calls;
    expect(call!.url).toBe(BASE);
    expect(call!.init).toMatchObject({ method: 'POST', headers: { 'content-type': 'application/octet-stream' } });
    expect(sameBytes(new Uint8Array(call!.init!.body as ArrayBuffer), blob)).toBe(true);

    const liar = mockFetch(() => Response.json({ ref: 'f'.repeat(32) }, { status: 201 }));
    await expectRejects(() => httpFileHost(BASE, liar.fn).put(blob), 'The file host stored something else. Nothing was sent.');
    const silent = mockFetch(() => Response.json({}, { status: 201 }));
    await expectRejects(() => httpFileHost(BASE, silent.fn).put(blob), 'stored something else');
    await expectRejects(() => httpFileHost(BASE, mockFetch(() => new Response('', { status: 413 })).fn).put(blob), 'too large');
    await expectRejects(() => httpFileHost(BASE, mockFetch(() => new Response('', { status: 500 })).fn).put(blob), '(500)');
  });

  it('the HTTP host gets by ref, returns undefined on 404, and never asks for a malformed ref', async () => {
    const { blob, file } = await sealed;
    const ok = mockFetch(() => new Response(ab(blob)));
    expect(sameBytes((await httpFileHost(BASE, ok.fn).get(file.ref))!, blob)).toBe(true);
    expect(ok.calls.map((x) => x.url)).toEqual([`${BASE}?ref=${file.ref}`]);

    expect(await httpFileHost(BASE, mockFetch(() => new Response('', { status: 404 })).fn).get(file.ref)).toBeUndefined();
    await expectRejects(() => httpFileHost(BASE, mockFetch(() => new Response('', { status: 503 })).fn).get(file.ref), '(503)');

    const never = mockFetch(() => new Response(ab(blob)));
    for (const ref of ['../../x', file.ref.toUpperCase(), `${file.ref}&ref=other`, '']) {
      expect(await httpFileHost(BASE, never.fn).get(ref)).toBeUndefined();
    }
    expect(never.calls).toEqual([]);
  });
});

// ---- the file host function -------------------------------------------------

/** A stand-in for the private Vercel Blob store the function writes to. */
const store = vi.hoisted(() => ({ files: new Map<string, Uint8Array>(), puts: [] as { path: string; opts: unknown }[] }));
vi.mock('@vercel/blob', () => ({
  put: async (path: string, body: Uint8Array, opts: { allowOverwrite?: boolean }) => {
    store.puts.push({ path, opts });
    // Like the real store: without allowOverwrite, a second write to a path fails.
    if (store.files.has(path) && !opts.allowOverwrite)
      throw new Error('Vercel Blob: This blob already exists, use `allowOverwrite: true` if you want to overwrite it.');
    store.files.set(path, new Uint8Array(body));
    return { pathname: path };
  },
  get: async (path: string) => {
    const found = store.files.get(path);
    // blob.size reads 0 here on purpose: the real store reported 0 for a private blob, which once emptied the response.
    return found ? { statusCode: 200, stream: new Response(found.slice().buffer as ArrayBuffer).body, blob: { size: 0 } } : null;
  },
}));

interface FileApi {
  POST(req: Request): Promise<Response>;
  GET(req: Request): Promise<Response>;
}
// Loaded by path, so the root type check doesn't follow it into @vercel/blob.
const API = '../../ui/api/file.ts';
const loadApi = (): Promise<FileApi> => import(/* @vite-ignore */ API) as Promise<FileApi>;
const apiSource = (): string => readFileSync(new URL(API, import.meta.url), 'utf8');

describe('the file host function (ui/api/file.ts)', () => {
  /** A constant like `const FILE_BUCKET = 128 * 1024;`, evaluated. */
  const constant = (src: string, name: string): number => {
    const m = new RegExp(`const ${name} = ([0-9_ *+]+);`).exec(src);
    if (!m) throw new Error(`${name} not found in ${API}`);
    return m[1]!.split('+').reduce((sum, t) => sum + t.split('*').reduce((p, f) => p * Number(f.trim().replaceAll('_', '')), 1), 0);
  };

  it('mirrors the size rule and the ref of src/file-format.ts', () => {
    const src = apiSource();
    expect(constant(src, 'FILE_BUCKET')).toBe(FILE_BUCKET);
    expect(constant(src, 'FILE_OVERHEAD')).toBe(FILE_OVERHEAD);
    expect(constant(src, 'FILE_MAX_BUCKETS')).toBe(FILE_MAX_BUCKETS);
    expect(src).toContain('const MAX_BODY = FILE_OVERHEAD + FILE_BUCKET * FILE_MAX_BUCKETS;');
    expect(src).toContain(`const REF = /^[0-9a-f]{${REF_BYTES * 2}}$/;`);
    expect(src).toContain(`createHash('sha256').update(body).digest('hex').slice(0, ${REF_BYTES * 2})`);
  });

  const viaFunction = (api: FileApi, ip = '198.51.100.1'): typeof fetch =>
    (async (input: string | URL | Request, init?: RequestInit) => {
      const req = new Request(String(input), { ...init, headers: { ...(init?.headers as Record<string, string>), 'x-forwarded-for': ip } });
      return req.method === 'POST' ? api.POST(req) : api.GET(req);
    }) as typeof fetch;
  const BASE = 'https://cleave.test/api/file';

  it('stores a sealed file under the ref the client computes, privately, and serves the same bytes back', async () => {
    const api = await loadApi();
    const host = httpFileHost(BASE, viaFunction(api));
    const att = toAttachment('cv.pdf', pdfBytes(150_000));
    const { blob, file } = await sealFile(a.sk, b.pk, att);
    expect(await host.put(blob)).toBe(file.ref); // httpFileHost checks the server's ref against its own
    expect(store.puts.at(-1)).toEqual({
      path: `f/${file.ref}`,
      opts: expect.objectContaining({ access: 'private', addRandomSuffix: false, allowOverwrite: false, ttlDays: 90 }),
    });
    expect(await host.put(blob)).toBe(file.ref); // the same bytes again: write-once, and still a success
    const back = (await host.get(file.ref))!;
    expect(sameBytes(back, blob)).toBe(true);
    expect(await openFile(b.sk, a.pk, a.pk, back, file)).toEqual(att);
    expect(await host.get('0'.repeat(32))).toBeUndefined();
  });

  it('refuses what is not a sealed file, and bad refs', async () => {
    const api = await loadApi();
    const post = (body: Uint8Array, ip = '198.51.100.2') =>
      api.POST(new Request(BASE, { method: 'POST', body: ab(body), headers: { 'x-forwarded-for': ip, 'content-type': 'application/octet-stream' } }));
    expect((await post(pdfBytes(5_000))).status).toBe(400); // a plain file, not padded and sealed
    expect((await post(new Uint8Array(FILE_OVERHEAD + FILE_BUCKET + 1))).status).toBe(400);
    expect((await post(new Uint8Array(FILE_OVERHEAD + (FILE_MAX_BUCKETS + 1) * FILE_BUCKET))).status).toBe(413);
    for (const ref of ['', 'xyz', '0'.repeat(31), 'A'.repeat(32), '../f/x']) {
      expect((await api.GET(new Request(`${BASE}?ref=${encodeURIComponent(ref)}`))).status, ref).toBe(400);
    }
    expect((await api.GET(new Request(`${BASE}?ref=${'0'.repeat(32)}`))).status).toBe(404);
  });

  it('brakes after 12 uploads from one address in ten minutes', async () => {
    const api = await loadApi();
    const post = (ip: string) =>
      api.POST(
        new Request(BASE, { method: 'POST', body: ab(new Uint8Array(1)), headers: { 'x-forwarded-for': `${ip}, 10.0.0.1`, 'content-type': 'application/octet-stream' } }),
      );
    for (let i = 0; i < 12; i++) expect((await post('203.0.113.7')).status).toBe(400);
    expect((await post('203.0.113.7')).status).toBe(429);
    expect((await post('203.0.113.8')).status).toBe(400); // someone else is not held up
    // IPv6 addresses count per /64: rotating the low 64 bits doesn't buy a fresh budget.
    for (let i = 0; i < 12; i++) expect((await post(`2001:db8:aa:bb::${i + 1}`)).status).toBe(400);
    expect((await post('2001:db8:aa:bb:ffff::9')).status).toBe(429);
    expect((await post('2001:db8:aa:bc::1')).status).toBe(400);
  });

  it('takes uploads only as raw bytes from the same site, so other sites can’t use their visitors to fill it', async () => {
    const api = await loadApi();
    const req = (headers: Record<string, string>) =>
      api.POST(new Request(BASE, { method: 'POST', body: ab(new Uint8Array(1)), headers: { 'x-forwarded-for': '198.51.100.40', ...headers } }));
    // No content type (a "simple" cross-site request needs none) or a form type: refused before reading the body.
    expect((await req({})).status).toBe(415);
    expect((await req({ 'content-type': 'text/plain' })).status).toBe(415);
    expect((await req({ 'content-type': 'application/octet-stream', 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await req({ 'content-type': 'application/octet-stream', 'sec-fetch-site': 'same-site' })).status).toBe(403);
    expect((await req({ 'content-type': 'application/octet-stream', 'sec-fetch-site': 'same-origin' })).status).toBe(400); // past the gate
    const get = (site: string) => api.GET(new Request(`${BASE}?ref=${'0'.repeat(32)}`, { headers: { 'sec-fetch-site': site, 'x-forwarded-for': '198.51.100.41' } }));
    expect((await get('cross-site')).status).toBe(403);
    expect((await get('same-origin')).status).toBe(404);
  });

  it('serves a stored file with its length, as a download the CDN may cache, and brakes repeated downloads', async () => {
    const api = await loadApi();
    const { blob, file } = await sealFile(a.sk, b.pk, toAttachment('cv.pdf', pdfBytes(20_000)));
    const ip = '198.51.100.50';
    expect((await api.POST(new Request(BASE, { method: 'POST', body: ab(blob), headers: { 'x-forwarded-for': ip, 'content-type': 'application/octet-stream' } }))).status).toBe(201);
    const res = await api.GET(new Request(`${BASE}?ref=${file.ref}`, { headers: { 'x-forwarded-for': ip } }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-length')).toBe(String(blob.length));
    expect(res.headers.get('content-type')).toBe('application/octet-stream');
    expect(res.headers.get('content-disposition')).toBe('attachment');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cdn-cache-control')).toContain('immutable');
    expect(sameBytes(new Uint8Array(await res.arrayBuffer()), blob)).toBe(true);
    // A stored blob that no longer hashes to its ref is never served (or cached) as a 200.
    const bad = store.files.get(`f/${file.ref}`)!;
    bad[100]! ^= 1;
    expect((await api.GET(new Request(`${BASE}?ref=${file.ref}`, { headers: { 'x-forwarded-for': '198.51.100.51' } }))).status).toBe(502);
    bad[100]! ^= 1;
    for (let i = 1; i < 120; i++) expect((await api.GET(new Request(`${BASE}?ref=${file.ref}`, { headers: { 'x-forwarded-for': ip } }))).status).toBe(200);
    expect((await api.GET(new Request(`${BASE}?ref=${file.ref}`, { headers: { 'x-forwarded-for': ip } }))).status).toBe(429);
  });
});
