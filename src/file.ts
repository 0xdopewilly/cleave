// Sealed attachments: a PDF or Word file (a resume, a one-pager) that goes with
// your note and opens only for your match. A file is far too big for the chain,
// so it is sealed on your device and parked with a dumb file host:
//
//   key  = HKDF-SHA256(ikm = s, salt = "cleave:file:v2", info = author's public key)
//   blob = 12-byte IV ‖ AES-256-GCM(key, header ‖ file ‖ zeros up to a 128 KiB step)
//   ref  = the first 16 bytes of SHA-256(blob)
//
// s = skA·pkB = skB·pkA, the same pair secret the notes use, under a different
// salt. The host stores the blob under its ref and checks nothing else; the ref
// travels inside the author's note, which is encrypted and on chain, and only the
// author's key can write that note. So:
//   - the host holds padded ciphertext it can't read, and learns its size only to
//     128 KiB. It does see when, and from which IP address, each upload and
//     download happens, which next to the leaveNote transaction can tie two
//     addresses to one match (THREAT-MODEL.md, Attachments);
//   - nobody can swap the file, not the host and not the other side of the pair
//     (who could derive the same key): the reader checks the ref before opening;
//   - the reader runs the same type and macro checks as the sender, so a modified
//     client can't skip them;
//   - nothing is uploaded until the note is sent, and a note needs a match.
// SPDX-License-Identifier: Apache-2.0
//
// Browser-safe: Web Crypto and fetch only.
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { pairSecret, publicKey, toHex } from './cleave.js';
import {
  FILE_BUCKET,
  FILE_KINDS,
  FILE_MAX,
  FILE_MAX_BUCKETS,
  FILE_OVERHEAD,
  NAME_MAX,
  REF_BYTES,
  attachmentProblems,
  cleanName,
  isRefHex,
  kindOfCode,
  sniffKind,
  validBlobLength,
  type Attachment,
  type FileRef,
} from './file-format.js';

export * from './file-format.js';

const FILE_VERSION = 1;
const IV = 12;
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });
type Key = Awaited<ReturnType<typeof crypto.subtle.importKey>>;
/** A standalone ArrayBuffer copy, which Web Crypto accepts under every TS lib setting. */
const ab = (u: Uint8Array): ArrayBuffer => u.slice().buffer as ArrayBuffer;

const be32 = (x: bigint): Uint8Array => {
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(x & 0xffn);
    x >>= 8n;
  }
  return out;
};
/** A point as 64 bytes, x ‖ y, each 32 bytes big-endian: the key material notes, files and chat derive from. */
export const pointBytes = (p: JubjubPoint): Uint8Array => {
  const out = new Uint8Array(64);
  out.set(be32(p.x), 0);
  out.set(be32(p.y), 32);
  return out;
};

async function fileKey(s: JubjubPoint, author: JubjubPoint): Promise<Key> {
  const ikm = await crypto.subtle.importKey('raw', ab(pointBytes(s)), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: ab(enc.encode('cleave:file:v2')), info: ab(pointBytes(author)) },
    ikm,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** The blob's address and integrity check: the first 16 bytes of its SHA-256, as hex. */
export async function blobRef(blob: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', ab(blob)));
  return toHex(h.slice(0, REF_BYTES));
}

/** Checks a picked file and turns it into an Attachment. Throws a sentence a person can act on. */
export function toAttachment(name: string, bytes: Uint8Array): Attachment {
  const problems = attachmentProblems(bytes);
  if (problems.length) throw new Error(problems.join(' '));
  const kind = sniffKind(bytes)!;
  return { name: cleanName(name, kind), kind, bytes };
}

/** Seals `a` from `sk`'s owner for the pair they share with `them`. Returns the blob to upload and the ref for the note. */
export async function sealFile(sk: bigint, them: JubjubPoint, a: Attachment): Promise<{ blob: Uint8Array; file: FileRef }> {
  const checked = toAttachment(a.name, a.bytes);
  if (checked.kind !== a.kind) throw new Error('That file is not what its type says.');
  const name = enc.encode(checked.name);
  const head = 3 + name.length + 4;
  const used = head + a.bytes.length;
  const pt = new Uint8Array(Math.ceil(used / FILE_BUCKET) * FILE_BUCKET);
  pt[0] = FILE_VERSION;
  pt[1] = FILE_KINDS[checked.kind].code;
  pt[2] = name.length;
  pt.set(name, 3);
  new DataView(pt.buffer).setUint32(3 + name.length, a.bytes.length);
  pt.set(a.bytes, head);
  const key = await fileKey(pairSecret(sk, them), publicKey(sk));
  const iv = crypto.getRandomValues(new Uint8Array(IV));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ab(iv) }, key, ab(pt)));
  const blob = new Uint8Array(IV + ct.length);
  blob.set(iv, 0);
  blob.set(ct, IV);
  return { blob, file: { ref: await blobRef(blob), kind: checked.kind, kb: Math.max(1, Math.ceil(a.bytes.length / 1024)) } };
}

/**
 * Opens the file `author` attached for the pair `sk`'s owner shares with `other`. `file` must come from the
 * author's note (decrypted from the chain), never from the host: the ref is what proves the blob is theirs.
 */
export async function openFile(sk: bigint, other: JubjubPoint, author: JubjubPoint, blob: Uint8Array, file: FileRef): Promise<Attachment> {
  if (!isRefHex(file.ref)) throw new Error('The note’s file reference is malformed.');
  if (!validBlobLength(blob.length)) throw new Error('The stored file has the wrong size.');
  if ((await blobRef(blob)) !== file.ref) throw new Error('The stored file is not the one in the note.');
  const key = await fileKey(pairSecret(sk, other), author);
  let pt: Uint8Array;
  try {
    pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ab(blob.slice(0, IV)) }, key, ab(blob.slice(IV))));
  } catch {
    throw new Error('This file can’t be opened with your key.');
  }
  if (pt[0] !== FILE_VERSION) throw new Error('Unknown file format.');
  const kind = kindOfCode(pt[1]!);
  const nl = pt[2]!;
  if (!kind || kind !== file.kind || nl > NAME_MAX) throw new Error('The file header is malformed.');
  const size = new DataView(pt.buffer, pt.byteOffset).getUint32(3 + nl);
  const head = 3 + nl + 4;
  if (size === 0 || size > FILE_MAX || head + size > pt.length) throw new Error('The file header is malformed.');
  const bytes = pt.slice(head, head + size);
  if (sniffKind(bytes) !== kind) throw new Error(`The file is not a valid ${FILE_KINDS[kind].label} file.`);
  // The sender's checks ran on the sender's device. Run them again here: a modified client could skip them.
  const problems = attachmentProblems(bytes);
  if (problems.length) throw new Error(`This file was refused: ${problems[0]}`);
  return { name: cleanName(dec.decode(pt.slice(3, 3 + nl)), kind), kind, bytes };
}

// ---- file hosts ------------------------------------------------------------

/** Where sealed blobs are parked. It sees only ciphertext and its ref. */
export interface FileHost {
  /** Stores `blob` and returns its ref. */
  put(blob: Uint8Array): Promise<string>;
  /** The blob stored under `ref`, or undefined if there is none. */
  get(ref: string): Promise<Uint8Array | undefined>;
}

/** An in-memory host: the Sandbox, and the tests. Same rules as the real one. */
export class MemoryFileHost implements FileHost {
  readonly blobs = new Map<string, Uint8Array>();
  async put(blob: Uint8Array): Promise<string> {
    if (!validBlobLength(blob.length)) throw new Error('The file host refused the file: wrong size.');
    const ref = await blobRef(blob);
    this.blobs.set(ref, blob.slice());
    return ref;
  }
  async get(ref: string): Promise<Uint8Array | undefined> {
    return isRefHex(ref) ? this.blobs.get(ref)?.slice() : undefined;
  }
}

/** The largest blob a host may return: IV and tag around FILE_MAX_BUCKETS buckets. */
const MAX_BLOB = FILE_OVERHEAD + FILE_MAX_BUCKETS * FILE_BUCKET;
const UPLOAD_TIMEOUT_MS = 120_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;

/** Reads a response body, refusing more than `max` bytes even when the host lies about the length or sends none. */
async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  if (Number(res.headers.get('content-length')) > max) throw new Error('The file host sent something too large to be a sealed file.');
  if (!res.body) return new Uint8Array(await res.arrayBuffer()).slice(0, max + 1);
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      throw new Error('The file host sent something too large to be a sealed file.');
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const timeout = (ms: number): AbortSignal | undefined => (typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(ms) : undefined);

/** The app's host: POST and GET on `base` (the site's /api/file). The ref it returns is checked against our own. */
export function httpFileHost(base: string, fetchFn: typeof fetch = fetch): FileHost {
  return {
    async put(blob) {
      const mine = await blobRef(blob);
      const res = await fetchFn(base, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: ab(blob),
        signal: timeout(UPLOAD_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(res.status === 413 ? 'The file host refused the file: too large.' : `The file host refused the file (${res.status}).`);
      const { ref } = (await res.json()) as { ref?: string };
      if (ref !== mine) throw new Error('The file host stored something else. Nothing was sent.');
      return mine;
    },
    async get(ref) {
      if (!isRefHex(ref)) return undefined;
      const res = await fetchFn(`${base}?ref=${ref}`, { signal: timeout(DOWNLOAD_TIMEOUT_MS) });
      if (res.status === 404) return undefined;
      if (!res.ok) throw new Error(`Could not fetch the file (${res.status}).`);
      return readCapped(res, MAX_BLOB);
    },
  };
}
