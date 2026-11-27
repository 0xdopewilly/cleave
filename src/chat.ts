// Conversations: as many messages as two matched members want to send each
// other, after the notes. The chain proves the match and gives the pair its
// secret; the messages travel off chain, as signed events on public Nostr relays
// (relay.ts). Sending one costs no DUST and needs no wallet approval, only the
// member key already in the browser.
//
//   ikm       = s as 64 bytes (x ‖ y, 32 bytes big-endian each), as for notes and files
//   relay key = HKDF-SHA256(ikm, salt "cleave:chat:v1", info "relay key", 48 bytes) mod (n − 1) + 1, on secp256k1
//   msg key   = HKDF-SHA256(ikm, salt "cleave:chat:v1", info "message key" ‖ author's public key), AES-256-GCM
//   event     = kind 30078, pubkey = the relay key's x-only public key, tags [["d", 16 random bytes]],
//               created_at = the send time in seconds, signed with the relay key (relay.ts)
//   content   = base64(12-byte IV ‖ AES-GCM(msg key, plaintext, AAD = "cleave:chat:v1|" ‖ d))
//
// Plaintext: [1][seq, 4 bytes][sent at in ms, 8 bytes][flags][text length, 2 bytes][text]
//            + if flags & 1: [kind][size KiB, 2 bytes][ref, 16 bytes]
//            then zeros up to a multiple of 256 bytes.
// seq counts each author's messages in the pair from 1, so a reader can tell
// when one is missing.
//
// s = skA·pkB = skB·pkA, so the two members derive the same relay key and the
// same two message keys, and nobody else can derive any of them.
//
// The relays are public: anyone can ask them for every kind-30078 event, and
// Cleave's events have a recognisable shape (one 32-hex d tag, content that
// decodes to 28 + 256·k bytes). So this is world-readable, for as long as the
// relays keep the events:
//   - one pubkey per pair, shared by both members. Nothing in it links the pair
//     to the room or the chain, but timing can (a thread that starts right after
//     a confirm on chain);
//   - when each message was sent (to the second) and its size to 256 bytes.
// A relay that receives a message learns more: the IP address of the socket that
// published it, and which pair keys that socket asked for. So a relay can tell
// which of the two members' connections wrote each message, and which threads
// belong to one member. The shared pubkey hides who wrote a message only from
// people who read the stored events later. None of the text, the file reference
// or the message numbers is visible to anyone but the pair.
//
// A relay can drop or hold back messages but can't change or forge one: events
// are signed, and the ciphertext is bound to its d tag. The app only reads the
// threads of mutual pairs, so a message to someone who isn't a match is never read.
//
// Both members hold the relay key and both message keys. So "me" and "them" are
// labels for the honest case, not a proof: a match could write a message that
// the other side's app shows as their own, and either member can replace or
// delete any message in the thread (a later event under the same d tag replaces
// it on the relays; a NIP-09 deletion asks them to drop it). The app keeps the
// highest message number it has seen from each side, so a message that vanishes
// that way shows as missing. Only the two of them can write to the thread.
// Files reuse file.ts unchanged: the same key per author per pair as a note's
// file, with a fresh IV each time.
// SPDX-License-Identifier: Apache-2.0
//
// Browser-safe: Web Crypto and @noble/* only.
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { schnorr } from '@noble/curves/secp256k1.js';
import { bytesToNumberBE, numberToBytesBE } from '@noble/curves/utils.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { pairSecret, publicKey } from './cleave.js';
import { pointBytes } from './file.js';
import { FILE_KINDS, FILE_MAX, REF_BYTES, isRefHex, kindOfCode, type FileRef } from './file-format.js';
import { CHAT_KIND, dTag, signEvent, verifyEvent, type NostrEvent } from './relay.js';

export { CHAT_KIND, CHAT_RELAYS, MemoryTransport, nostrTransport, verifyEvent } from './relay.js';
export type { ChatTransport, NostrEvent, RelayStatus, SubscribeOptions } from './relay.js';

/** The longest message, in characters (Unicode code points). */
export const CHAT_TEXT_MAX = 2000;
/** The longest message, in UTF-8 bytes. Only text heavy in emoji or CJK reaches it before CHAT_TEXT_MAX. */
export const CHAT_BYTES_MAX = 6000;
/** Plaintexts are padded to a multiple of this, so a relay learns a message's size only to 256 bytes. */
export const CHAT_PAD = 256;

const VERSION = 1;
const HAS_FILE = 1;
const IV = 12;
const TAG = 16;
/** version, seq, at, flags, text length. */
const HEAD = 1 + 4 + 8 + 1 + 2;
/** kind, size in KiB, ref. */
const FILE_FIELDS = 1 + 2 + REF_BYTES;
/** The largest plaintext: the longest text with a file, padded. */
export const CHAT_PLAIN_MAX = Math.ceil((HEAD + CHAT_BYTES_MAX + FILE_FIELDS) / CHAT_PAD) * CHAT_PAD;
/** Messages claiming to be older than this are refused. */
const AT_MIN = Date.UTC(2024, 0, 1);
/** How far ahead of this device's clock a message may claim to be: clocks drift. */
const AT_SKEW_MS = 24 * 60 * 60 * 1000;
/** The highest message number. The field has 32 bits; nobody writes 16 million messages, so a larger one is refused as junk. */
export const CHAT_SEQ_MAX = 0xffffff;
/** nextSeq ignores one of your numbers that is more than this far above the one before it (see nextSeq). */
const SEQ_JUMP = 1000;
/** orderThread counts at most this many missing messages per side. */
export const CHAT_MISSING_CAP = 1000;
const SALT = 'cleave:chat:v1';
const D_HEX = /^[0-9a-f]{32}$/;
/** Order of the secp256k1 group. */
const SECP256K1_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

const enc = new TextEncoder();
const strictDec = new TextDecoder('utf-8', { fatal: true });
type Key = Awaited<ReturnType<typeof crypto.subtle.importKey>>;
/** A standalone ArrayBuffer copy, which Web Crypto accepts under every TS lib setting. */
const ab = (u: Uint8Array): ArrayBuffer => u.slice().buffer as ArrayBuffer;
const aad = (d: string): ArrayBuffer => ab(enc.encode(`${SALT}|${d}`));

/** Everything a member needs to write and read one pair's thread. Derive once per pair and keep it. */
export interface ChatKeys {
  /** The pair's relay identity: an x-only secp256k1 public key, hex. Both members have the same one. */
  relayPk: string;
  /** Its secret key, 32 bytes. Both members have the same one. */
  relaySk: Uint8Array;
  /** Seals what this member writes. */
  mine: Key;
  /** Opens what the other member writes. */
  theirs: Key;
}

/** What a message says. */
export interface ChatPayload {
  /** This author's message number in the pair: 1, 2, 3, ... (see nextSeq). */
  seq: number;
  /** When it was written, in ms since the epoch. */
  at: number;
  text: string;
  /** A sealed PDF or Word file, uploaded with file.ts's sealFile and a FileHost before sending. */
  file?: FileRef;
}

/** A message as opened from the thread. */
export interface ChatMessageData extends ChatPayload {
  /** The event id: unique per message. */
  id: string;
  from: 'me' | 'them';
}

/** The keys for the thread `sk`'s owner shares with `them`. */
export async function chatKeys(sk: bigint, them: JubjubPoint): Promise<ChatKeys> {
  const ikm = await crypto.subtle.importKey('raw', ab(pointBytes(pairSecret(sk, them))), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const salt = ab(enc.encode(SALT));
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: ab(enc.encode('relay key')) }, ikm, 48 * 8));
  const relaySk = numberToBytesBE((bytesToNumberBE(bits) % (SECP256K1_N - 1n)) + 1n, 32);
  const messageKey = (author: JubjubPoint): Promise<Key> => {
    const label = enc.encode('message key');
    const info = new Uint8Array(label.length + 64);
    info.set(label, 0);
    info.set(pointBytes(author), label.length);
    return crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt, info: ab(info) },
      ikm,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  };
  const [mine, theirs] = await Promise.all([messageKey(publicKey(sk)), messageKey(them)]);
  return { relayPk: bytesToHex(schnorr.getPublicKey(relaySk)), relaySk, mine, theirs };
}

/** The size of `text` as it would be sent (trimmed): characters and UTF-8 bytes. For a counter next to the box. */
export function chatSize(text: string): { chars: number; bytes: number } {
  const t = text.trim();
  return { chars: [...t].length, bytes: enc.encode(t).length };
}

const fileOk = (f: FileRef): boolean =>
  isRefHex(f.ref) &&
  Object.prototype.hasOwnProperty.call(FILE_KINDS, f.kind) &&
  Number.isInteger(f.kb) &&
  f.kb >= 1 &&
  f.kb <= FILE_MAX / 1024;

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Problems with a message before it is sent, as sentences a person can act on. Empty when it can be sent. */
export function chatProblems(text: string, file?: FileRef): string[] {
  const out: string[] = [];
  const { chars, bytes } = chatSize(text);
  if (chars > CHAT_TEXT_MAX) out.push(`The message is ${plural(chars - CHAT_TEXT_MAX, 'character')} too long. The limit is ${CHAT_TEXT_MAX}.`);
  else if (bytes > CHAT_BYTES_MAX) out.push(`The message is ${plural(bytes - CHAT_BYTES_MAX, 'byte')} too long. Emoji and some scripts take more room, so shorten it or send it in two parts.`);
  if (chars === 0 && !file) out.push('Write a message or attach a file.');
  if (file && !fileOk(file)) out.push('The attachment reference is malformed.');
  return out;
}

function pack(p: ChatPayload): Uint8Array {
  const t = enc.encode(p.text.trim());
  const used = HEAD + t.length + (p.file ? FILE_FIELDS : 0);
  const out = new Uint8Array(Math.ceil(used / CHAT_PAD) * CHAT_PAD);
  const v = new DataView(out.buffer);
  v.setUint8(0, VERSION);
  v.setUint32(1, p.seq);
  v.setBigUint64(5, BigInt(p.at));
  v.setUint8(13, p.file ? HAS_FILE : 0);
  v.setUint16(14, t.length);
  out.set(t, HEAD);
  if (p.file) {
    const at = HEAD + t.length;
    v.setUint8(at, FILE_KINDS[p.file.kind].code);
    v.setUint16(at + 1, p.file.kb);
    out.set(hexToBytes(p.file.ref), at + 3);
  }
  return out;
}

/** The payload in `b`, or undefined if anything about it is off. */
function unpack(b: Uint8Array, now: number): ChatPayload | undefined {
  if (b.length < CHAT_PAD || b.length % CHAT_PAD !== 0 || b.length > CHAT_PLAIN_MAX) return undefined;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (v.getUint8(0) !== VERSION) return undefined;
  const seq = v.getUint32(1);
  const atBig = v.getBigUint64(5);
  const flags = v.getUint8(13);
  const tl = v.getUint16(14);
  if (seq < 1 || seq > CHAT_SEQ_MAX || (flags & ~HAS_FILE) !== 0 || tl > CHAT_BYTES_MAX) return undefined;
  if (atBig < BigInt(AT_MIN) || atBig > BigInt(now + AT_SKEW_MS)) return undefined;
  let end = HEAD + tl;
  if (end + (flags & HAS_FILE ? FILE_FIELDS : 0) > b.length) return undefined;
  let text: string;
  try {
    text = strictDec.decode(b.subarray(HEAD, end));
  } catch {
    return undefined;
  }
  if ([...text].length > CHAT_TEXT_MAX) return undefined;
  let file: FileRef | undefined;
  if (flags & HAS_FILE) {
    const kind = kindOfCode(v.getUint8(end));
    const kb = v.getUint16(end + 1);
    const ref = bytesToHex(b.subarray(end + 3, end + FILE_FIELDS));
    if (!kind || kb < 1 || kb > FILE_MAX / 1024 || !isRefHex(ref)) return undefined;
    file = { ref, kind, kb };
    end += FILE_FIELDS;
  }
  if (!text.trim() && !file) return undefined;
  for (let i = end; i < b.length; i++) if (b[i] !== 0) return undefined;
  return { seq, at: Number(atBig), text, ...(file ? { file } : {}) };
}

function toBase64(b: Uint8Array): string {
  let s = '';
  for (const v of b) s += String.fromCharCode(v);
  return btoa(s);
}

function fromBase64(s: string): Uint8Array | undefined {
  if (s.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return undefined;
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Seals `payload` as this member's message in the pair `keys` belongs to: a signed event ready for
 * ChatTransport.publish. The text is trimmed. Throws chatProblems' sentences if it can't be sent.
 */
export async function sealChat(keys: ChatKeys, payload: ChatPayload): Promise<NostrEvent> {
  const problems = chatProblems(payload.text, payload.file);
  if (!Number.isInteger(payload.seq) || payload.seq < 1 || payload.seq > CHAT_SEQ_MAX) problems.push('The message number is out of range.');
  if (!Number.isSafeInteger(payload.at) || payload.at < AT_MIN) problems.push('The message time is out of range.');
  if (problems.length) throw new Error(problems.join(' '));
  const d = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
  const iv = crypto.getRandomValues(new Uint8Array(IV));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ab(iv), additionalData: aad(d) }, keys.mine, ab(pack(payload))));
  const body = new Uint8Array(IV + ct.length);
  body.set(iv, 0);
  body.set(ct, IV);
  return signEvent(
    { pubkey: keys.relayPk, created_at: Math.floor(payload.at / 1000), kind: CHAT_KIND, tags: [['d', d]], content: toBase64(body) },
    keys.relaySk,
  );
}

/**
 * Opens `ev` if it is a message in the pair `keys` belongs to: checked, decrypted and parsed. Anything else
 * (another pair's event, a forged or altered one, a malformed one) gives undefined. Never throws.
 */
export async function openChat(keys: ChatKeys, ev: NostrEvent): Promise<ChatMessageData | undefined> {
  try {
    if (typeof ev !== 'object' || ev === null || ev.kind !== CHAT_KIND || ev.pubkey !== keys.relayPk || !Array.isArray(ev.tags)) return undefined;
    const d = dTag(ev);
    if (d === undefined || !D_HEX.test(d)) return undefined;
    if (!verifyEvent(ev)) return undefined;
    const raw = typeof ev.content === 'string' ? fromBase64(ev.content) : undefined;
    if (!raw) return undefined;
    const body = raw.length - IV - TAG;
    if (body < CHAT_PAD || body % CHAT_PAD !== 0 || body > CHAT_PLAIN_MAX) return undefined;
    const params = { name: 'AES-GCM', iv: ab(raw.subarray(0, IV)), additionalData: aad(d) };
    const sealed = ab(raw.subarray(IV));
    for (const [from, key] of [
      ['them', keys.theirs],
      ['me', keys.mine],
    ] as const) {
      let pt: Uint8Array;
      try {
        pt = new Uint8Array(await crypto.subtle.decrypt(params, key, sealed));
      } catch {
        continue;
      }
      const p = unpack(pt, Date.now());
      if (!p || Math.floor(p.at / 1000) !== ev.created_at) return undefined;
      return { id: ev.id, from, ...p };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * The seq for this member's next message: one more than the highest of theirs in the thread, so it survives a new
 * device. Treated as a hint, not a fact: the other member can write a message that opens as yours (see the header),
 * so a number more than 1,000 above the one before it, or a lowest number far above how many you have, is
 * ignored. Otherwise one message numbered 16,777,215 would stop you sending in the thread for good.
 */
export function nextSeq(msgs: readonly ChatMessageData[]): number {
  const seqs = [...new Set(msgs.filter((m) => m.from === 'me' && Number.isInteger(m.seq) && m.seq >= 1).map((m) => m.seq))].sort((a, b) => a - b);
  if (seqs.length === 0 || seqs[0]! > seqs.length + SEQ_JUMP) return 1;
  let top = seqs[0]!;
  for (const s of seqs) {
    if (s > top + SEQ_JUMP) break;
    top = s;
  }
  return Math.min(top + 1, CHAT_SEQ_MAX);
}

/**
 * The thread in reading order (sent time, then seq, then id), without duplicate ids, and how many messages
 * each side is missing: seq numbers from 1 to the highest seen that never arrived, at most CHAT_MISSING_CAP.
 * The same seq twice under different ids (two devices) is kept and not counted as missing. `known` raises the
 * highest seq per side to one seen before (kept on the device), so messages removed from the relays count too.
 */
export function orderThread<T extends ChatMessageData>(
  msgs: readonly T[],
  known: { me?: number; them?: number } = {},
): { messages: T[]; missing: { me: number; them: number } } {
  const byId = new Map<string, T>();
  for (const m of msgs) if (!byId.has(m.id)) byId.set(m.id, m);
  const messages = [...byId.values()].sort((a, b) => a.at - b.at || a.seq - b.seq || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const missing = (who: 'me' | 'them'): number => {
    const seqs = new Set<number>();
    const k = known[who];
    let max = Number.isInteger(k) && k! >= 1 ? Math.min(k!, CHAT_SEQ_MAX) : 0;
    for (const m of messages) {
      if (m.from !== who || !Number.isInteger(m.seq) || m.seq < 1) continue;
      seqs.add(m.seq);
      if (m.seq > max) max = m.seq;
    }
    return Math.min(max - seqs.size, CHAT_MISSING_CAP);
  };
  return { messages, missing: { me: missing('me'), them: missing('them') } };
}
