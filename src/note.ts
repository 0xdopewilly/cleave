// Sealed notes: a short message, plus a way to reach you, that the other side
// reads only once you match. Before a match the note stays on your device.
// After it, leaveNote() stores it on chain encrypted for the pair:
//
//   key   = HKDF-SHA256(ikm = s, salt = "cleave:note:v2", info = author's public key)
//   index = H(6, s, author)
//   cell  = 12-byte IV ‖ AES-256-GCM(key, padded plaintext) = 256 bytes
//
// A note can also point at a sealed attachment (a PDF or Word file, see file.ts):
// its kind, size and 16-byte ref ride inside this encrypted cell, so only the pair
// learns there is a file at all, and only the author's key can say which one.
//
// Plaintext layouts (228 bytes, zero-padded):
//   v1: [1][len][text ≤ 180][len][contact ≤ 40]
//   v2: [2][flags][len][text ≤ 160][len][contact ≤ 40]  + if flags & 1: [kind][size KiB, 2 bytes][ref, 16 bytes]
// New notes are v2; v1 notes already on chain still open.
//
// s = skA·pkB = skB·pkA, which only the two of them can compute, so only they
// can find the note or read it. The plaintext is padded to a fixed size, so the
// ciphertext doesn't even show how long the note is.
// SPDX-License-Identifier: Apache-2.0
//
// Browser-safe: Web Crypto only.
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { pureCircuits, type Ledger } from '../contract/index.js';
import { pairSecret, publicKey } from './cleave.js';
import { FILE_KINDS, FILE_MAX, REF_BYTES, isRefHex, kindOfCode, type FileRef } from './file-format.js';

export const NOTE_BYTES = 256;
const IV = 12;
const TAG = 16;
/** Plaintext capacity: 256 − IV − GCM tag. */
export const NOTE_PLAIN = NOTE_BYTES - IV - TAG;
export const NOTE_LIMITS = { text: 160, contact: 40 } as const;
/** v1 notes (already on chain) allowed a longer text. */
const V1_LIMITS = { text: 180, contact: 40 } as const;
const NOTE_VERSION = 2;
const HAS_FILE = 1;

export interface Note {
  /** What you'd say if it's mutual. */
  text: string;
  /** How to reach you: a Telegram, X or email. Only the match ever sees it. */
  contact: string;
  /** A sealed attachment that goes with the note. Set by the engine when it uploads the file. */
  file?: FileRef;
}

const enc = new TextEncoder();
const dec = new TextDecoder();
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
const pointBytes = (p: JubjubPoint): Uint8Array => {
  const out = new Uint8Array(64);
  out.set(be32(p.x), 0);
  out.set(be32(p.y), 32);
  return out;
};

export function noteProblems(n: Note): string[] {
  const out: string[] = [];
  const t = enc.encode(n.text.trim()).length;
  const c = enc.encode(n.contact.trim()).length;
  if (t > NOTE_LIMITS.text) out.push(`The note is ${t - NOTE_LIMITS.text} bytes too long.`);
  if (c > NOTE_LIMITS.contact) out.push(`The contact is ${c - NOTE_LIMITS.contact} bytes too long.`);
  if (!t && !c && !n.file) out.push('Write a note or a way to reach you.');
  if (
    n.file &&
    (!isRefHex(n.file.ref) ||
      !Object.prototype.hasOwnProperty.call(FILE_KINDS, n.file.kind) ||
      !Number.isInteger(n.file.kb) ||
      n.file.kb < 1 ||
      n.file.kb > FILE_MAX / 1024)
  )
    out.push('The attachment reference is malformed.');
  return out;
}

function pack(n: Note): Uint8Array {
  const problems = noteProblems(n);
  if (problems.length) throw new Error(problems.join(' '));
  const out = new Uint8Array(NOTE_PLAIN);
  const t = enc.encode(n.text.trim());
  const c = enc.encode(n.contact.trim());
  out[0] = NOTE_VERSION;
  out[1] = n.file ? HAS_FILE : 0;
  let at = 2;
  out[at++] = t.length;
  out.set(t, at);
  at += t.length;
  out[at++] = c.length;
  out.set(c, at);
  at += c.length;
  if (n.file) {
    out[at++] = FILE_KINDS[n.file.kind].code;
    out[at++] = n.file.kb >> 8;
    out[at++] = n.file.kb & 0xff;
    for (let i = 0; i < REF_BYTES; i++) out[at++] = parseInt(n.file.ref.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function unpack(b: Uint8Array): Note {
  if (b[0] === 1) {
    const tl = Math.min(b[1]!, V1_LIMITS.text);
    const text = dec.decode(b.slice(2, 2 + tl));
    const cl = Math.min(b[2 + tl]!, V1_LIMITS.contact);
    const contact = dec.decode(b.slice(3 + tl, 3 + tl + cl));
    return { text, contact };
  }
  if (b[0] !== NOTE_VERSION) throw new Error('Unknown note format');
  const flags = b[1]!;
  let at = 2;
  const tl = Math.min(b[at++]!, NOTE_LIMITS.text);
  const text = dec.decode(b.slice(at, at + tl));
  at += tl;
  const cl = Math.min(b[at++]!, NOTE_LIMITS.contact);
  const contact = dec.decode(b.slice(at, at + cl));
  at += cl;
  if (!(flags & HAS_FILE)) return { text, contact };
  const kind = kindOfCode(b[at++]!);
  const kb = (b[at]! << 8) | b[at + 1]!;
  at += 2;
  const ref = Array.from(b.slice(at, at + REF_BYTES), (v) => v.toString(16).padStart(2, '0')).join('');
  // A malformed reference is dropped, not trusted: the text still shows.
  if (!kind || kb < 1 || kb > FILE_MAX / 1024 || !isRefHex(ref)) return { text, contact };
  return { text, contact, file: { ref, kind, kb } };
}

async function noteKey(s: JubjubPoint, author: JubjubPoint): Promise<Key> {
  const ikm = await crypto.subtle.importKey('raw', ab(pointBytes(s)), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: ab(enc.encode('cleave:note:v2')), info: ab(pointBytes(author)) },
    ikm,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

const toCells = (b: Uint8Array): Uint8Array[] => Array.from({ length: 8 }, (_, i) => b.slice(i * 32, i * 32 + 32));
const fromCells = (cells: readonly Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(NOTE_BYTES);
  cells.slice(0, 8).forEach((c, i) => out.set(c.slice(0, 32), i * 32));
  return out;
};

/** Encrypts `note` from `sk`'s owner to `them`, as the 8 × 32-byte cells leaveNote() stores. */
export async function sealNote(sk: bigint, them: JubjubPoint, note: Note): Promise<Uint8Array[]> {
  const s = pairSecret(sk, them);
  const key = await noteKey(s, publicKey(sk));
  const iv = crypto.getRandomValues(new Uint8Array(IV));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ab(iv) }, key, ab(pack(note))));
  const out = new Uint8Array(NOTE_BYTES);
  out.set(iv, 0);
  out.set(ct, IV);
  return toCells(out);
}

/** Decrypts a note `author` left for the pair `sk`'s owner shares with `other`. */
export async function openNote(sk: bigint, other: JubjubPoint, author: JubjubPoint, cells: readonly Uint8Array[]): Promise<Note> {
  const s = pairSecret(sk, other);
  const key = await noteKey(s, author);
  const b = fromCells(cells);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ab(b.slice(0, IV)) }, key, ab(b.slice(IV)));
  return unpack(new Uint8Array(pt));
}

/** Where `author`'s note for this pair lives. */
export const noteIndex = (sk: bigint, other: JubjubPoint, author: JubjubPoint): Uint8Array =>
  pureCircuits.noteIndex(pairSecret(sk, other), author);

/** Both notes for the pair `sk`'s owner shares with `them`: mine and theirs, decrypted, if posted. */
export async function pairNotes(ledger: Ledger, sk: bigint, them: JubjubPoint): Promise<{ mine?: Note; theirs?: Note }> {
  const me = publicKey(sk);
  const read = async (author: JubjubPoint): Promise<Note | undefined> => {
    const i = noteIndex(sk, them, author);
    if (!ledger.notes.member(i)) return undefined;
    try {
      return await openNote(sk, them, author, ledger.notes.lookup(i));
    } catch {
      return undefined;
    }
  };
  const [mine, theirs] = await Promise.all([read(me), read(them)]);
  return { ...(mine ? { mine } : {}), ...(theirs ? { theirs } : {}) };
}

/** Whether `sk`'s owner already left their note for `them`. */
export const noteLeft = (ledger: Ledger, sk: bigint, them: JubjubPoint): boolean =>
  ledger.notes.member(noteIndex(sk, them, publicKey(sk)));
