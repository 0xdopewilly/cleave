// Cleave: conversations. The chat crypto (src/chat.ts) and the relay plumbing
// (src/relay.ts): keys, sealing and opening, every way an event is refused,
// thread order and gaps, NIP-01 ids and signatures, the in-memory relay, and the
// WebSocket transport against a scripted fake relay.
// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { schnorr } from '@noble/curves/secp256k1.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as M from '../cleave.js';
import {
  CHAT_BYTES_MAX,
  CHAT_KIND,
  CHAT_MISSING_CAP,
  CHAT_PAD,
  CHAT_PLAIN_MAX,
  CHAT_RELAYS,
  CHAT_SEQ_MAX,
  CHAT_TEXT_MAX,
  chatKeys,
  chatProblems,
  chatSize,
  nextSeq,
  openChat,
  orderThread,
  sealChat,
  type ChatKeys,
  type ChatMessageData,
  type ChatPayload,
} from '../chat.js';
import { FILE_KINDS, type FileRef } from '../file.js';
import {
  BACKOFF_S,
  IDLE_MS,
  MAX_FRAME,
  MemoryBus,
  MemoryTransport,
  PAGE_MIN,
  PENALTY_MS,
  PROBE_MS,
  STRIKES_MAX,
  eventId,
  nostrTransport,
  serializeEvent,
  signEvent,
  verifyEvent,
  type NostrEvent,
  type UnsignedEvent,
} from '../relay.js';
import { be32 } from './harness.js';

// ---- the chat crypto, replicated ---------------------------------------------
//
// The same HKDF, AES-GCM and layout as src/chat.ts, written out again so the
// tests pin the format and can play a dishonest client.

type Key = Awaited<ReturnType<typeof crypto.subtle.importKey>>;
const enc = new TextEncoder();
const ab = (u: Uint8Array): ArrayBuffer => u.slice().buffer as ArrayBuffer;
const SECP_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const pointBytes = (p: JubjubPoint): Uint8Array => {
  const out = new Uint8Array(64);
  out.set(be32(p.x), 0);
  out.set(be32(p.y), 32);
  return out;
};
const cat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const ikmOf = (sk: bigint, them: JubjubPoint) =>
  crypto.subtle.importKey('raw', ab(pointBytes(M.pairSecret(sk, them))), 'HKDF', false, ['deriveBits', 'deriveKey']);
const hkdfBits = async (sk: bigint, them: JubjubPoint, info: Uint8Array, bytes: number): Promise<Uint8Array> =>
  new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: ab(enc.encode('cleave:chat:v1')), info: ab(info) }, await ikmOf(sk, them), bytes * 8),
  );
const msgInfo = (author: JubjubPoint) => cat(enc.encode('message key'), pointBytes(author));
/** The raw AES key for `author`'s messages in the pair, as either member derives it. */
const rawMsgKey = (sk: bigint, them: JubjubPoint, author: JubjubPoint) => hkdfBits(sk, them, msgInfo(author), 32);
const aesKey = async (raw: Uint8Array): Promise<Key> => crypto.subtle.importKey('raw', ab(raw), 'AES-GCM', false, ['encrypt', 'decrypt']);
const aadOf = (d: string) => ab(enc.encode(`cleave:chat:v1|${d}`));

const b64 = (b: Uint8Array): string => Buffer.from(b).toString('base64');
const unb64 = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, 'base64'));

interface Fields {
  version?: number;
  seq?: number;
  at?: number | bigint;
  flags?: number;
  text?: Uint8Array;
  textLen?: number;
  file?: { code: number; kb: number; ref: Uint8Array };
  padTo?: number;
  tail?: Uint8Array;
}
/** A plaintext in the chat layout, with any field set to anything. */
function plain(f: Fields = {}): Uint8Array {
  const text = f.text ?? enc.encode('hello');
  const head = new Uint8Array(16);
  const v = new DataView(head.buffer);
  v.setUint8(0, f.version ?? 1);
  v.setUint32(1, f.seq ?? 1);
  v.setBigUint64(5, BigInt(f.at ?? Date.now()));
  v.setUint8(13, f.flags ?? (f.file ? 1 : 0));
  v.setUint16(14, f.textLen ?? text.length);
  const file = f.file ? cat(Uint8Array.of(f.file.code, f.file.kb >> 8, f.file.kb & 0xff), f.file.ref) : new Uint8Array(0);
  const body = cat(head, text, file, f.tail ?? new Uint8Array(0));
  const out = new Uint8Array(f.padTo ?? Math.ceil(body.length / CHAT_PAD) * CHAT_PAD);
  out.set(body.slice(0, out.length));
  return out;
}

const randomD = () => bytesToHex(crypto.getRandomValues(new Uint8Array(16)));

/** An event built by hand: by default a valid message from `keys`' owner, with any part replaced. */
async function craft(
  keys: ChatKeys,
  o: { pt?: Uint8Array; key?: Key; d?: string; aadD?: string; tags?: string[][]; kind?: number; created_at?: number; content?: string; sk?: Uint8Array } = {},
): Promise<NostrEvent> {
  const d = o.d ?? randomD();
  const pt = o.pt ?? plain();
  const at = Number(new DataView(pt.buffer, pt.byteOffset).getBigUint64(5));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ab(iv), additionalData: aadOf(o.aadD ?? d) }, o.key ?? keys.mine, ab(pt)));
  const sk = o.sk ?? keys.relaySk;
  const u: UnsignedEvent = {
    pubkey: bytesToHex(schnorr.getPublicKey(sk)),
    created_at: o.created_at ?? Math.floor(at / 1000),
    kind: o.kind ?? CHAT_KIND,
    tags: o.tags ?? [['d', d]],
    content: o.content ?? b64(cat(iv, ct)),
  };
  return signEvent(u, sk);
}
/** Re-signs `ev` after changing it, so only the change itself can make it fail. */
const resign = (keys: ChatKeys, ev: NostrEvent, change: Partial<UnsignedEvent>): NostrEvent =>
  signEvent({ pubkey: ev.pubkey, created_at: ev.created_at, kind: ev.kind, tags: ev.tags, content: ev.content, ...change }, keys.relaySk);

const pdfRef = (): FileRef => ({ ref: randomD(), kind: 'pdf', kb: 312 });

// ---- members -------------------------------------------------------------------

let alice: { secretKey: bigint; publicKey: JubjubPoint };
let bob: { secretKey: bigint; publicKey: JubjubPoint };
let carol: { secretKey: bigint; publicKey: JubjubPoint };
/** Alice's and Bob's keys for their thread, and Carol's for hers with each of them. */
let ab_: ChatKeys, ba: ChatKeys, ca: ChatKeys, cb: ChatKeys, ac: ChatKeys;

beforeAll(async () => {
  alice = M.newIdentity();
  bob = M.newIdentity();
  carol = M.newIdentity();
  [ab_, ba, ca, cb, ac] = await Promise.all([
    chatKeys(alice.secretKey, bob.publicKey),
    chatKeys(bob.secretKey, alice.publicKey),
    chatKeys(carol.secretKey, alice.publicKey),
    chatKeys(carol.secretKey, bob.publicKey),
    chatKeys(alice.secretKey, carol.publicKey),
  ]);
});

const say = (text: string, seq = 1, extra: Partial<ChatPayload> = {}): ChatPayload => ({ seq, at: Date.now(), text, ...extra });

// ---- keys ----------------------------------------------------------------------

describe('chat keys', () => {
  it('gives both members of a pair the same relay key, derived as specified', async () => {
    expect(ab_.relayPk).toBe(ba.relayPk);
    expect(bytesToHex(ab_.relaySk)).toBe(bytesToHex(ba.relaySk));
    expect(ab_.relayPk).toMatch(/^[0-9a-f]{64}$/);
    expect(ab_.relaySk.length).toBe(32);
    const bits = await hkdfBits(alice.secretKey, bob.publicKey, enc.encode('relay key'), 48);
    const x = (BigInt(`0x${bytesToHex(bits)}`) % (SECP_N - 1n)) + 1n;
    expect(bytesToHex(ab_.relaySk)).toBe(x.toString(16).padStart(64, '0'));
    expect(ab_.relayPk).toBe(bytesToHex(schnorr.getPublicKey(ab_.relaySk)));
  });

  it('gives every pair its own relay key', () => {
    const pks = new Set([ab_.relayPk, ca.relayPk, cb.relayPk]);
    expect(pks.size).toBe(3);
    expect(ac.relayPk).toBe(ca.relayPk);
  });

  it('derives one message key per author, which both members can derive', async () => {
    const [aliceByAlice, aliceByBob, bobByBob] = await Promise.all([
      rawMsgKey(alice.secretKey, bob.publicKey, alice.publicKey),
      rawMsgKey(bob.secretKey, alice.publicKey, alice.publicKey),
      rawMsgKey(bob.secretKey, alice.publicKey, bob.publicKey),
    ]);
    expect(bytesToHex(aliceByAlice)).toBe(bytesToHex(aliceByBob));
    expect(bytesToHex(aliceByAlice)).not.toBe(bytesToHex(bobByBob));
    // What Alice seals opens with the independently derived key for Alice, and not with Bob's.
    const ev = await sealChat(ab_, say('pinned'));
    const raw = unb64(ev.content);
    const params = { name: 'AES-GCM', iv: ab(raw.slice(0, 12)), additionalData: aadOf(ev.tags[0]![1]!) };
    const pt = new Uint8Array(await crypto.subtle.decrypt(params, await aesKey(aliceByAlice), ab(raw.slice(12))));
    expect(pt[0]).toBe(1);
    await expect(crypto.subtle.decrypt(params, await aesKey(bobByBob), ab(raw.slice(12)))).rejects.toThrow();
  });

  it("keeps a third member out: Carol's keys open nothing in Alice and Bob's thread", async () => {
    const ev = await sealChat(ab_, say('for bob only'));
    expect(await openChat(ca, ev)).toBeUndefined();
    expect(await openChat(cb, ev)).toBeUndefined();
    // Even pointed at the right relay pubkey, Carol's message keys don't open it.
    expect(await openChat({ ...ca, relayPk: ab_.relayPk }, ev)).toBeUndefined();
    expect(await openChat({ ...cb, relayPk: ab_.relayPk }, ev)).toBeUndefined();
  });
});

// ---- sealing and opening ----------------------------------------------------------

describe('sealChat and openChat', () => {
  it('round-trips Alice to Bob: Bob reads it as theirs, Alice as hers', async () => {
    const p = say('Hi Bob. Coffee on Thursday?', 1);
    const ev = await sealChat(ab_, p);
    const forBob = await openChat(ba, ev);
    expect(forBob).toEqual({ id: ev.id, from: 'them', seq: 1, at: p.at, text: p.text });
    expect(forBob).not.toHaveProperty('file');
    expect(await openChat(ab_, ev)).toEqual({ ...forBob, from: 'me' });
  });

  it('round-trips Bob to Alice with a file, and a file with no text', async () => {
    const file = pdfRef();
    const ev = await sealChat(ba, say('Here is my resume.', 3, { file }));
    expect(await openChat(ab_, ev)).toMatchObject({ from: 'them', seq: 3, text: 'Here is my resume.', file });
    const docx: FileRef = { ref: randomD(), kind: 'docx', kb: 2048 };
    const only = await sealChat(ba, say('', 4, { file: docx }));
    expect(await openChat(ab_, only)).toMatchObject({ from: 'them', seq: 4, text: '', file: docx });
    expect(await openChat(ba, only)).toMatchObject({ from: 'me', file: docx });
  });

  it('trims the text and keeps any script intact', async () => {
    const text = 'Grüße, 你好, مرحبا, 👋🏽 and a\nsecond line';
    const ev = await sealChat(ab_, say(`  \n${text}\n\n  `));
    expect((await openChat(ba, ev))?.text).toBe(text);
  });

  it('makes a NIP-78 event: kind 30078, one random d tag, the pair pubkey, created_at in seconds', async () => {
    const at = Date.now();
    const ev = await sealChat(ab_, { seq: 1, at, text: 'x' });
    expect(ev.kind).toBe(30078);
    expect(ev.pubkey).toBe(ab_.relayPk);
    expect(ev.created_at).toBe(Math.floor(at / 1000));
    expect(ev.tags).toHaveLength(1);
    expect(ev.tags[0]![0]).toBe('d');
    expect(ev.tags[0]![1]).toMatch(/^[0-9a-f]{32}$/);
    expect(ev.content).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(verifyEvent(ev)).toBe(true);
    const independent = createHash('sha256')
      .update(JSON.stringify([0, ev.pubkey, ev.created_at, ev.kind, ev.tags, ev.content]))
      .digest('hex');
    expect(ev.id).toBe(independent);
  });

  it('uses a fresh d tag and IV every time, so the same message never looks the same', async () => {
    const p = say('same words');
    const [x, y] = await Promise.all([sealChat(ab_, p), sealChat(ab_, p)]);
    expect(x.tags[0]![1]).not.toBe(y.tags[0]![1]);
    expect(x.content).not.toBe(y.content);
    expect(x.id).not.toBe(y.id);
  });

  it('pins the plaintext layout: header fields big-endian, then zeros', async () => {
    const file = pdfRef();
    const at = Date.now();
    const ev = await sealChat(ab_, { seq: 0x00abcdef, at, text: 'abc', file });
    const raw = unb64(ev.content);
    const key = await aesKey(await rawMsgKey(alice.secretKey, bob.publicKey, alice.publicKey));
    const pt = new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ab(raw.slice(0, 12)), additionalData: aadOf(ev.tags[0]![1]!) }, key, ab(raw.slice(12))),
    );
    const v = new DataView(pt.buffer);
    expect(pt.length).toBe(256);
    expect(v.getUint8(0)).toBe(1);
    expect(v.getUint32(1)).toBe(0x00abcdef);
    expect(Number(v.getBigUint64(5))).toBe(at);
    expect(v.getUint8(13)).toBe(1);
    expect(v.getUint16(14)).toBe(3);
    expect(new TextDecoder().decode(pt.slice(16, 19))).toBe('abc');
    expect(pt[19]).toBe(FILE_KINDS.pdf.code);
    expect(v.getUint16(20)).toBe(312);
    expect(bytesToHex(pt.slice(22, 38))).toBe(file.ref);
    expect(pt.slice(38).every((b) => b === 0)).toBe(true);
  });
});

describe('padding', () => {
  const sizeOf = async (text: string, file?: FileRef) => unb64((await sealChat(ab_, say(text, 1, file ? { file } : {}))).content).length - 12 - 16;

  it('pads every plaintext to a multiple of 256 bytes', async () => {
    // n bytes of text in at most 2000 characters: ASCII up to 2000 bytes, then three-byte CJK.
    const ofBytes = (n: number) => (n <= CHAT_TEXT_MAX ? 'x'.repeat(n) : '你'.repeat(Math.floor(n / 3)) + 'x'.repeat(n % 3));
    for (const n of [1, 100, 240, 241, 1000, 4000, CHAT_BYTES_MAX]) {
      expect(chatSize(ofBytes(n)).bytes).toBe(n);
      const size = await sizeOf(ofBytes(n));
      expect(size % CHAT_PAD).toBe(0);
      expect(size).toBeLessThanOrEqual(CHAT_PLAIN_MAX);
    }
    expect((await sizeOf('', pdfRef())) % CHAT_PAD).toBe(0);
  });

  it('hides the length within a bucket and shows only the bucket', async () => {
    expect(await sizeOf('a')).toBe(256);
    expect(await sizeOf('a'.repeat(240))).toBe(256);
    expect(await sizeOf('a'.repeat(241))).toBe(512);
    expect(await sizeOf('a'.repeat(200), pdfRef())).toBe(256);
    expect(await sizeOf('a'.repeat(222), pdfRef())).toBe(512);
  });
});

// ---- everything openChat refuses ----------------------------------------------------

describe('openChat refuses', () => {
  const refused = async (ev: unknown, keys: ChatKeys = ba) => expect(await openChat(keys, ev as NostrEvent)).toBeUndefined();

  it('a hand-made event in the right format opens (the baseline for the rest)', async () => {
    const ev = await craft(ab_, { pt: plain({ seq: 7, text: enc.encode('crafted') }) });
    expect(await openChat(ba, ev)).toMatchObject({ from: 'them', seq: 7, text: 'crafted' });
  });

  it('another kind', async () => {
    const ev = await sealChat(ab_, say('x'));
    await refused(resign(ab_, ev, { kind: 1 }));
    await refused(resign(ab_, ev, { kind: 30079 }));
  });

  it('another pubkey: an event from a different pair, or signed by anyone else', async () => {
    await refused(await sealChat(ac, say('to carol')));
    const stranger = schnorr.keygen().secretKey;
    await refused(await craft(ab_, { sk: stranger }));
    // The pair's pubkey with a stranger's signature.
    const ev = await sealChat(ab_, say('x'));
    const forged = signEvent({ ...ev, pubkey: bytesToHex(schnorr.getPublicKey(stranger)) }, stranger);
    await refused({ ...forged, pubkey: ev.pubkey });
  });

  it('a missing, repeated or malformed d tag', async () => {
    const d = randomD();
    await refused(await craft(ab_, { d, tags: [] }));
    await refused(await craft(ab_, { d, tags: [['e', d]] }));
    await refused(await craft(ab_, { d, tags: [['d', d], ['d', d]] }));
    await refused(await craft(ab_, { d, tags: [['d', d, 'extra']] }));
    await refused(await craft(ab_, { d: d.toUpperCase(), aadD: d.toUpperCase() }));
    await refused(await craft(ab_, { d: d.slice(2), aadD: d.slice(2) }));
    await refused(await craft(ab_, { d: `${d}00`, aadD: `${d}00` }));
  });

  it('an id that is not the hash of the event', async () => {
    const ev = await sealChat(ab_, say('x'));
    await refused({ ...ev, created_at: ev.created_at + 1 });
    await refused({ ...ev, id: ev.id.replace(/^./, (c) => (c === '0' ? '1' : '0')) });
  });

  it('a bad signature', async () => {
    const ev = await sealChat(ab_, say('x'));
    await refused({ ...ev, sig: ev.sig.replace(/.$/, (c) => (c === '0' ? '1' : '0')) });
    await refused({ ...ev, sig: '00'.repeat(64) });
  });

  it('ciphertext with one bit flipped, even re-signed', async () => {
    const ev = await sealChat(ab_, say('x'));
    const raw = unb64(ev.content);
    for (const at of [0, 12, 100, raw.length - 1]) {
      const bad = raw.slice();
      bad[at] ^= 1;
      await refused(resign(ab_, ev, { content: b64(bad) }));
    }
  });

  it('the same ciphertext moved under another d tag (the AAD binds it)', async () => {
    const ev = await sealChat(ab_, say('x'));
    await refused(resign(ab_, ev, { tags: [['d', randomD()]] }));
  });

  it('the wrong pair: keys for another thread, even with the right pubkey', async () => {
    const ev = await sealChat(ab_, say('x'));
    await refused(ev, ca);
    await refused(ev, { ...ac, relayPk: ab_.relayPk, relaySk: ab_.relaySk });
  });

  it('an unknown version', async () => {
    await refused(await craft(ab_, { pt: plain({ version: 2 }) }));
    await refused(await craft(ab_, { pt: plain({ version: 0 }) }));
  });

  it('seq 0, or above 16,777,215', async () => {
    await refused(await craft(ab_, { pt: plain({ seq: 0 }) }));
    await refused(await craft(ab_, { pt: plain({ seq: CHAT_SEQ_MAX + 1 }) }));
    await refused(await craft(ab_, { pt: plain({ seq: 0xffffffff }) }));
    expect(await openChat(ba, await craft(ab_, { pt: plain({ seq: CHAT_SEQ_MAX }) }))).toMatchObject({ seq: CHAT_SEQ_MAX });
  });

  it('text over the limits, declared lengths past the end, or invalid UTF-8', async () => {
    await refused(await craft(ab_, { pt: plain({ text: enc.encode('a'.repeat(CHAT_TEXT_MAX + 1)) }) }));
    await refused(await craft(ab_, { pt: plain({ text: enc.encode('é'.repeat(3001)) }) })); // 6002 bytes
    await refused(await craft(ab_, { pt: plain({ text: new Uint8Array(10), textLen: 300, padTo: 256 }) }));
    await refused(await craft(ab_, { pt: plain({ text: Uint8Array.of(0xc3, 0x28) }) }));
    expect(await openChat(ba, await craft(ab_, { pt: plain({ text: enc.encode('a'.repeat(CHAT_TEXT_MAX)) }) }))).toBeDefined();
  });

  it('empty text with no file', async () => {
    await refused(await craft(ab_, { pt: plain({ text: new Uint8Array(0) }) }));
    await refused(await craft(ab_, { pt: plain({ text: enc.encode('   ') }) }));
  });

  it('a file with an unknown kind, a size out of range, or a ref cut off', async () => {
    const ref = crypto.getRandomValues(new Uint8Array(16));
    expect(await openChat(ba, await craft(ab_, { pt: plain({ file: { code: 1, kb: 1, ref } }) }))).toMatchObject({ file: { kind: 'pdf', kb: 1 } });
    await refused(await craft(ab_, { pt: plain({ file: { code: 0, kb: 10, ref } }) }));
    await refused(await craft(ab_, { pt: plain({ file: { code: 3, kb: 10, ref } }) }));
    await refused(await craft(ab_, { pt: plain({ file: { code: 1, kb: 0, ref } }) }));
    await refused(await craft(ab_, { pt: plain({ file: { code: 2, kb: 2049, ref } }) }));
    // The file flag set, but the text runs to the end of the plaintext: no room for the ref.
    await refused(await craft(ab_, { pt: plain({ flags: 1, text: enc.encode('a'.repeat(240)) }) }));
  });

  it('unknown flags, bytes hidden in the padding, or a plaintext that is not padded', async () => {
    await refused(await craft(ab_, { pt: plain({ flags: 2 }) }));
    await refused(await craft(ab_, { pt: plain({ tail: Uint8Array.of(0, 0, 7) }) }));
    await refused(await craft(ab_, { pt: plain({ padTo: 100 }) }));
    await refused(await craft(ab_, { pt: plain({ padTo: CHAT_PLAIN_MAX + CHAT_PAD }) }));
    expect(await openChat(ba, await craft(ab_, { pt: plain({ padTo: 1024 }) }))).toBeDefined();
  });

  it('a sent time out of range, or one that disagrees with created_at', async () => {
    await refused(await craft(ab_, { pt: plain({ at: Date.UTC(2023, 5, 1) }) }));
    await refused(await craft(ab_, { pt: plain({ at: Date.now() + 2 * 24 * 3600_000 }) }));
    // Far in the future, yet created_at stays a safe integer: the event verifies and decrypts, and unpack must refuse it.
    const far = await craft(ab_, { pt: plain({ at: 2n ** 62n }) });
    expect(verifyEvent(far)).toBe(true);
    expect(Number.isSafeInteger(far.created_at)).toBe(true);
    await refused(far);
    const at = Date.now();
    await refused(await craft(ab_, { pt: plain({ at }), created_at: Math.floor(at / 1000) - 60 }));
  });

  it('content that is not base64 or not a sealed size', async () => {
    await refused(await craft(ab_, { content: 'not base64!' }));
    // A length that is a multiple of 4, so only the alphabet check can refuse it.
    await refused(await craft(ab_, { content: 'ab!=' }));
    const real = await sealChat(ab_, say('x'));
    await refused(resign(ab_, real, { content: `${real.content.slice(0, 8)}!${real.content.slice(9)}` }));
    await refused(await craft(ab_, { content: b64(crypto.getRandomValues(new Uint8Array(12 + 16 + 100))) }));
    await refused(await craft(ab_, { content: '' }));
  });

  it('things that are not events at all, without throwing', async () => {
    for (const junk of [null, undefined, 'event', 42, [], {}, { kind: CHAT_KIND, pubkey: ab_.relayPk }, { kind: CHAT_KIND, pubkey: ab_.relayPk, tags: [null] }])
      await refused(junk);
  });
});

// ---- deniability: what the other member can do with your key ----------------------------

describe('a message the other member wrote as you', () => {
  it('opens as yours, and a huge number on it neither blocks sending nor can exceed the bound', async () => {
    // Bob derives Alice's message key (both members can), and signs with the pair's relay key.
    const aliceKeyByBob = await aesKey(await rawMsgKey(bob.secretKey, alice.publicKey, alice.publicKey));
    const planted = await craft(ba, { key: aliceKeyByBob, pt: plain({ seq: CHAT_SEQ_MAX, text: enc.encode('not from alice') }) });
    const m = await openChat(ab_, planted);
    expect(m).toMatchObject({ from: 'me', seq: CHAT_SEQ_MAX, text: 'not from alice' });
    const mine = await openChat(ab_, await sealChat(ab_, say('real one', 1)));
    const thread = [mine!, m!];
    expect(nextSeq(thread)).toBe(2);
    const next = await sealChat(ab_, say('still sending', nextSeq(thread)));
    expect(await openChat(ba, next)).toMatchObject({ from: 'them', seq: 2, text: 'still sending' });
    // One numbered past the bound doesn't open at all.
    expect(await openChat(ab_, await craft(ba, { key: aliceKeyByBob, pt: plain({ seq: 0xffffffff }) }))).toBeUndefined();
  });
});

// ---- chatProblems -------------------------------------------------------------------

describe('chatProblems', () => {
  it('is empty for text, for a file alone, and at the limits', () => {
    expect(chatProblems('hello')).toEqual([]);
    expect(chatProblems('', pdfRef())).toEqual([]);
    expect(chatProblems('a'.repeat(CHAT_TEXT_MAX))).toEqual([]);
    expect(chatProblems('é'.repeat(CHAT_TEXT_MAX))).toEqual([]); // 4000 bytes
    expect(chatProblems(`  ${'a'.repeat(CHAT_TEXT_MAX)}  \n`)).toEqual([]);
  });

  it('asks for something to send', () => {
    expect(chatProblems('')).toEqual(['Write a message or attach a file.']);
    expect(chatProblems(' \n\t ')).toEqual(['Write a message or attach a file.']);
  });

  it('says how much too long, in characters or in bytes', () => {
    expect(chatProblems('a'.repeat(CHAT_TEXT_MAX + 1))).toEqual(['The message is 1 character too long. The limit is 2000.']);
    expect(chatProblems('a'.repeat(CHAT_TEXT_MAX + 25))).toEqual(['The message is 25 characters too long. The limit is 2000.']);
    // 1600 emoji: within 2000 characters, but 6400 bytes.
    expect(chatProblems('😀'.repeat(1600))).toEqual([
      'The message is 400 bytes too long. Emoji and some scripts take more room, so shorten it or send it in two parts.',
    ]);
    expect(chatSize(' 😀é ')).toEqual({ chars: 2, bytes: 6 });
  });

  it('refuses a malformed attachment reference', () => {
    for (const file of [
      { ref: 'xyz', kind: 'pdf', kb: 1 },
      { ref: randomD(), kind: 'exe', kb: 1 },
      { ref: randomD(), kind: 'pdf', kb: 0 },
      { ref: randomD(), kind: 'pdf', kb: 2049 },
      { ref: randomD(), kind: 'pdf', kb: 1.5 },
      { ref: randomD(), kind: 'toString', kb: 1 },
    ])
      expect(chatProblems('hi', file as unknown as FileRef)).toEqual(['The attachment reference is malformed.']);
  });

  it('sealChat throws the same sentences, and refuses a bad seq or time', async () => {
    await expect(sealChat(ab_, say(''))).rejects.toThrow('Write a message or attach a file.');
    await expect(sealChat(ab_, say('a'.repeat(CHAT_TEXT_MAX + 2)))).rejects.toThrow('The message is 2 characters too long.');
    await expect(sealChat(ab_, say('hi', 0))).rejects.toThrow('The message number is out of range.');
    await expect(sealChat(ab_, say('hi', 1.5))).rejects.toThrow('The message number is out of range.');
    await expect(sealChat(ab_, say('hi', 2 ** 32))).rejects.toThrow('The message number is out of range.');
    await expect(sealChat(ab_, say('hi', CHAT_SEQ_MAX + 1))).rejects.toThrow('The message number is out of range.');
    await expect(sealChat(ab_, { seq: 1, at: 1000, text: 'hi' })).rejects.toThrow('The message time is out of range.');
  });
});

// ---- thread order --------------------------------------------------------------------

describe('nextSeq and orderThread', () => {
  let n = 0;
  const msg = (from: 'me' | 'them', seq: number, at: number, id?: string): ChatMessageData => ({
    id: id ?? (++n).toString(16).padStart(64, '0'),
    from,
    seq,
    at,
    text: `${from} ${seq}`,
  });

  it('nextSeq is one more than my highest, whatever theirs are', () => {
    expect(nextSeq([])).toBe(1);
    expect(nextSeq([msg('them', 9, 1)])).toBe(1);
    expect(nextSeq([msg('me', 1, 1), msg('me', 5, 2), msg('me', 2, 3), msg('them', 40, 4)])).toBe(6);
    // History that starts late (older pages not loaded) still carries on from the top.
    expect(nextSeq(Array.from({ length: 300 }, (_, i) => msg('me', 900 + i, i)))).toBe(1200);
  });

  it('nextSeq ignores a number of mine far above the rest: the other member could have planted it', () => {
    expect(nextSeq([msg('me', 1, 1), msg('me', 2, 2), msg('me', CHAT_SEQ_MAX, 3)])).toBe(3);
    expect(nextSeq([msg('me', CHAT_SEQ_MAX, 1)])).toBe(1);
    expect(nextSeq([msg('me', 1, 1), msg('me', 2, 2), msg('me', 1002, 3), msg('me', 50_000, 4)])).toBe(1003);
  });

  it('counts at most CHAT_MISSING_CAP missing, and counts up to a number seen before (kept on the device)', () => {
    expect(orderThread([msg('them', 1, 1), msg('them', CHAT_SEQ_MAX, 2)]).missing.them).toBe(CHAT_MISSING_CAP);
    // Two of their newest messages were removed from the relays after this device saw number 3.
    expect(orderThread([msg('me', 1, 1), msg('them', 1, 2)], { them: 3 }).missing).toEqual({ me: 0, them: 2 });
    expect(orderThread([msg('me', 1, 1)], { me: 2 }).missing).toEqual({ me: 1, them: 0 });
    expect(orderThread([msg('them', 4, 1)], { them: 2 }).missing.them).toBe(3);
  });

  it('orders by sent time, then seq, then id', () => {
    const a = msg('me', 2, 1000, 'b'.repeat(64));
    const b = msg('them', 1, 1000, 'a'.repeat(64));
    const c = msg('them', 1, 1000, 'c'.repeat(64));
    const d = msg('me', 1, 500);
    const e = msg('them', 2, 2000);
    expect(orderThread([e, a, c, b, d]).messages).toEqual([d, b, c, a, e]);
  });

  it('drops repeated ids, keeping the first', () => {
    const a = msg('me', 1, 10);
    const again = { ...a, text: 'changed' };
    const { messages } = orderThread([a, again, msg('them', 1, 20)]);
    expect(messages).toHaveLength(2);
    expect(messages[0]!.text).toBe('me 1');
  });

  it('counts the seq numbers each side is missing', () => {
    const t = orderThread([msg('me', 1, 1), msg('me', 2, 2), msg('me', 4, 3), msg('them', 3, 4)]);
    expect(t.missing).toEqual({ me: 1, them: 2 });
    expect(orderThread([]).missing).toEqual({ me: 0, them: 0 });
    expect(orderThread([msg('me', 1, 1), msg('them', 1, 2), msg('them', 2, 3)]).missing).toEqual({ me: 0, them: 0 });
  });

  it('keeps the same seq from two devices and does not count it as missing', () => {
    const t = orderThread([msg('me', 1, 1), msg('me', 2, 2), msg('me', 2, 3), msg('me', 3, 4)]);
    expect(t.messages).toHaveLength(4);
    expect(t.missing.me).toBe(0);
    expect(nextSeq(t.messages)).toBe(4);
  });

  it('keeps extra fields on the caller’s message type', () => {
    const tagged = [{ ...msg('them', 1, 5), pending: false }, { ...msg('me', 1, 4), pending: true }];
    const { messages } = orderThread(tagged);
    expect(messages.map((m) => m.pending)).toEqual([true, false]);
  });
});

// ---- NIP-01 ids and signatures ---------------------------------------------------------

describe('verifyEvent', () => {
  const sk3 = hexToBytes('00'.repeat(31) + '03');
  const base = (): UnsignedEvent => ({
    pubkey: bytesToHex(schnorr.getPublicKey(sk3)),
    created_at: 1_700_000_000,
    kind: CHAT_KIND,
    tags: [['d', '0'.repeat(32)]],
    content: 'say "hi"\nand\\or\ttab',
  });

  it('agrees with the BIP-340 test vector 0 (the signature scheme underneath)', () => {
    expect(bytesToHex(schnorr.getPublicKey(sk3))).toBe('f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9');
    const sig = schnorr.sign(new Uint8Array(32), sk3, new Uint8Array(32));
    expect(bytesToHex(sig)).toBe(
      'e907831f80848d1069a5371b402410364bdf1c5f8307b0084c55f1ce2dca821525f66a4a85ea8b71e482a74f382d2ce5ebeee8fdb2172f477df4900d310536c0',
    );
  });

  it('serializes as NIP-01 says and hashes that to the id', () => {
    const u = base();
    expect(serializeEvent(u)).toBe(
      `[0,"${u.pubkey}",1700000000,30078,[["d","${'0'.repeat(32)}"]],"say \\"hi\\"\\nand\\\\or\\ttab"]`,
    );
    expect(eventId(u)).toBe(createHash('sha256').update(serializeEvent(u), 'utf8').digest('hex'));
    const ev = signEvent(u, sk3);
    expect(ev.id).toBe(eventId(u));
    expect(verifyEvent(ev)).toBe(true);
    expect(schnorr.verify(hexToBytes(ev.sig), hexToBytes(ev.id), hexToBytes(ev.pubkey))).toBe(true);
  });

  it('refuses any change to a signed event', () => {
    const ev = signEvent(base(), sk3);
    expect(verifyEvent({ ...ev, content: ev.content + ' ' })).toBe(false);
    expect(verifyEvent({ ...ev, tags: [] })).toBe(false);
    expect(verifyEvent({ ...ev, kind: 1 })).toBe(false);
    expect(verifyEvent({ ...ev, created_at: ev.created_at + 1 })).toBe(false);
    const other = schnorr.keygen();
    expect(verifyEvent({ ...ev, pubkey: bytesToHex(other.publicKey) })).toBe(false);
  });

  it('refuses malformed shapes without throwing', () => {
    const ev = signEvent(base(), sk3);
    for (const bad of [
      null,
      'x',
      [ev],
      { ...ev, id: ev.id.toUpperCase() },
      { ...ev, pubkey: ev.pubkey.slice(2) },
      { ...ev, sig: ev.sig + '00' },
      { ...ev, created_at: 1.5 },
      { ...ev, created_at: -1 },
      { ...ev, kind: 70000 },
      { ...ev, kind: '30078' },
      { ...ev, tags: [['d', 5]] },
      { ...ev, tags: 'd' },
      { ...ev, content: undefined },
      { ...ev, sig: 'ff'.repeat(64) },
    ])
      expect(verifyEvent(bad)).toBe(false);
  });
});

// ---- the in-memory relay -------------------------------------------------------------------

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

describe('MemoryTransport', () => {
  it('delivers stored history, then live events, only for the asked authors, each once, never synchronously', async () => {
    const bus = new MemoryBus();
    const t = new MemoryTransport({ bus });
    const one = await sealChat(ab_, say('one', 1));
    const other = await sealChat(ac, say('elsewhere', 1));
    expect(await t.publish(one)).toBe(1);
    expect(await t.publish(other)).toBe(1);
    const got: string[] = [];
    const live: boolean[] = [];
    const history: string[] = [];
    t.subscribe(
      [ab_.relayPk],
      (ev, isLive) => {
        got.push(ev.id);
        live.push(isLive);
      },
      { onHistory: (url) => history.push(url) },
    );
    expect(got).toEqual([]);
    await tick();
    expect(got).toEqual([one.id]);
    expect(history).toEqual(['memory']);
    const two = await sealChat(ba, say('two', 1));
    expect(await t.publish(two)).toBe(1);
    expect(await t.publish(one)).toBe(1);
    await tick();
    expect(got).toEqual([one.id, two.id]);
    expect(live).toEqual([false, true]);
    t.close();
  });

  it('refuses invalid events, stops after unsubscribe and after close', async () => {
    const bus = new MemoryBus();
    const t = new MemoryTransport({ bus });
    const ev = await sealChat(ab_, say('x'));
    expect(await t.publish({ ...ev, sig: '00'.repeat(64) })).toBe(0);
    const got: string[] = [];
    const stop = t.subscribe([ab_.relayPk], (e) => got.push(e.id));
    stop();
    await t.publish(ev);
    await tick();
    expect(got).toEqual([]);
    const listener = vi.fn();
    t.onStatus(listener);
    expect(t.status()).toEqual([{ url: 'memory', up: true }]);
    t.close();
    expect(listener).toHaveBeenCalled();
    expect(t.status()).toEqual([{ url: 'memory', up: false }]);
    expect(await t.publish(await sealChat(ab_, say('late')))).toBe(0);
  });

  it('carries a whole conversation between two transports on one bus', async () => {
    const bus = new MemoryBus();
    const aliceT = new MemoryTransport({ bus, latencyMs: 2 });
    const bobT = new MemoryTransport({ bus, latencyMs: 2 });
    const aliceSees: ChatMessageData[] = [];
    const bobSees: ChatMessageData[] = [];
    aliceT.subscribe([ab_.relayPk], (ev) => void openChat(ab_, ev).then((m) => m && aliceSees.push(m)));
    bobT.subscribe([ba.relayPk], (ev) => void openChat(ba, ev).then((m) => m && bobSees.push(m)));
    const t0 = Date.now();
    await aliceT.publish(await sealChat(ab_, { seq: nextSeq(aliceSees), at: t0, text: 'Hi Bob' }));
    await tick(20);
    await bobT.publish(await sealChat(ba, { seq: nextSeq(bobSees), at: t0 + 1, text: 'Hi Alice' }));
    await tick(20);
    await aliceT.publish(await sealChat(ab_, { seq: nextSeq(aliceSees), at: t0 + 2, text: 'Thursday?' }));
    await tick(20);
    const a = orderThread(aliceSees);
    const b = orderThread(bobSees);
    expect(a.messages.map((m) => `${m.from}:${m.seq}:${m.text}`)).toEqual(['me:1:Hi Bob', 'them:1:Hi Alice', 'me:2:Thursday?']);
    expect(b.messages.map((m) => `${m.from}:${m.seq}:${m.text}`)).toEqual(['them:1:Hi Bob', 'me:1:Hi Alice', 'them:2:Thursday?']);
    expect(a.missing).toEqual({ me: 0, them: 0 });
    aliceT.close();
    bobT.close();
  });

  it('keeps only the newest event per pubkey and d tag, like a relay', () => {
    const bus = new MemoryBus();
    const sk = schnorr.keygen().secretKey;
    const pubkey = bytesToHex(schnorr.getPublicKey(sk));
    const old = signEvent({ pubkey, created_at: 100, kind: CHAT_KIND, tags: [['d', 'a']], content: 'old' }, sk);
    const neu = signEvent({ pubkey, created_at: 200, kind: CHAT_KIND, tags: [['d', 'a']], content: 'new' }, sk);
    expect(bus.put(old)).toBe(true);
    expect(bus.put(neu)).toBe(true);
    expect(bus.put(old)).toBe(true);
    expect(bus.query(new Set([pubkey])).map((e) => e.content)).toEqual(['new']);
  });
});

// ---- the WebSocket transport, against a scripted relay ----------------------------------------

/** A WebSocket whose server side the test plays. */
class FakeWS {
  static all: FakeWS[] = [];
  static throwFor = new Set<string>();
  onopen: ((ev: unknown) => unknown) | null = null;
  onmessage: ((ev: { data: unknown }) => unknown) | null = null;
  onclose: ((ev: unknown) => unknown) | null = null;
  onerror: ((ev: unknown) => unknown) | null = null;
  readonly sent: unknown[][] = [];
  closedByClient = false;
  constructor(readonly url: string) {
    if (FakeWS.throwFor.has(url)) throw new Error('refused');
    FakeWS.all.push(this);
  }
  send(data: string): void {
    this.sent.push(JSON.parse(data) as unknown[]);
  }
  close(): void {
    this.closedByClient = true;
  }
  // The relay's side.
  open(): void {
    this.onopen?.({});
  }
  recv(msg: unknown): void {
    this.onmessage?.({ data: typeof msg === 'string' ? msg : JSON.stringify(msg) });
  }
  drop(): void {
    this.onerror?.({});
    this.onclose?.({});
  }
  /** What the client sent of one type: REQ, EVENT or CLOSE. */
  of(type: string): unknown[][] {
    return this.sent.filter((m) => m[0] === type);
  }
}
const sockets = (url: string) => FakeWS.all.filter((w) => w.url === url);
const last = (url: string) => sockets(url).at(-1)!;

const relaySk = schnorr.keygen().secretKey;
const relayPk = bytesToHex(schnorr.getPublicKey(relaySk));
let evN = 0;
const ev = (pubkeySk: Uint8Array = relaySk, kind = CHAT_KIND): NostrEvent =>
  signEvent(
    { pubkey: bytesToHex(schnorr.getPublicKey(pubkeySk)), created_at: 1_750_000_000 + evN, kind, tags: [['d', (++evN).toString(16).padStart(32, '0')]], content: b64(crypto.getRandomValues(new Uint8Array(40))) },
    pubkeySk,
  );

describe('nostrTransport', () => {
  const A = 'wss://a.example';
  const B = 'wss://b.example';
  const C = 'wss://c.example';
  beforeEach(() => {
    FakeWS.all = [];
    FakeWS.throwFor.clear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const make = (urls = [A, B], publishTimeoutMs?: number) => nostrTransport(urls, { WebSocket: FakeWS, ...(publishTimeoutMs ? { publishTimeoutMs } : {}) });

  it('defaults to the five chat relays and connects to none until asked', () => {
    const t = nostrTransport(undefined, { WebSocket: FakeWS });
    expect(t.status()).toEqual(CHAT_RELAYS.map((url) => ({ url, up: false })));
    expect(FakeWS.all).toHaveLength(0);
    t.subscribe([relayPk], () => {});
    expect(FakeWS.all.map((w) => w.url)).toEqual([...CHAT_RELAYS]);
    t.close();
  });

  it('closing a socket that is still connecting leaves an error handler (Node’s ws emits one and would crash without it)', () => {
    const t = make([A, B]);
    t.subscribe([relayPk], () => {});
    last(A).open();
    t.close();
    for (const w of FakeWS.all) {
      expect(w.closedByClient).toBe(true);
      expect(typeof w.onerror).toBe('function');
      // What ws does after close() on a connecting socket: an 'error' event, then 'close'.
      expect(() => w.drop()).not.toThrow();
    }
  });

  it('sends one REQ per relay, then delivers history and live events once each, across relays', () => {
    const t = make();
    const onStatus = vi.fn();
    t.onStatus(onStatus);
    const got: string[] = [];
    t.subscribe([relayPk], (e) => got.push(e.id));
    last(A).open();
    last(B).open();
    expect(onStatus).toHaveBeenCalledTimes(2);
    expect(t.status()).toEqual([
      { url: A, up: true },
      { url: B, up: true },
    ]);
    const [reqA] = last(A).of('REQ');
    expect(reqA![2]).toEqual({ kinds: [30078], authors: [relayPk], limit: 1000 });
    expect(reqA![1]).toMatch(/^[0-9a-f]{16}$/);
    const subId = reqA![1];
    // Each relay gets its own random id, so two relays can't match up one client's requests by id.
    const subB = last(B).of('REQ')[0]![1];
    expect(subB).not.toBe(subId);
    const [h1, h2, live] = [ev(), ev(), ev()];
    last(A).recv(['EVENT', subId, h1]);
    last(A).recv(['EVENT', subId, h2]);
    last(A).recv(['EOSE', subId]);
    last(B).recv(['EVENT', subB, h2]);
    last(B).recv(['EVENT', subB, h1]);
    last(B).recv(['EOSE', subB]);
    last(B).recv(['EVENT', subB, live]);
    last(A).recv(['EVENT', subId, live]);
    expect(got).toEqual([h1.id, h2.id, live.id]);
    // Under A's id, B's events are nobody's.
    last(B).recv(['EVENT', subId, ev()]);
    expect(got).toHaveLength(3);
    t.close();
  });

  it('drops invalid, unasked-for, oversize and garbled frames, and survives NOTICE', () => {
    const t = make([A]);
    const got: string[] = [];
    const sub = t.subscribe([relayPk], (e) => got.push(e.id));
    last(A).open();
    const subId = last(A).of('REQ')[0]![1];
    const good = ev();
    last(A).recv(['EVENT', subId, { ...ev(), sig: '00'.repeat(64) }]); // bad signature
    last(A).recv(['EVENT', subId, { ...good, content: 'changed' }]); // id mismatch
    last(A).recv(['EVENT', subId, ev(schnorr.keygen().secretKey)]); // an author we didn't ask for
    last(A).recv(['EVENT', subId, ev(relaySk, 1)]); // another kind
    last(A).recv(['EVENT', 'someone-else', good]); // another subscription
    const big = ev();
    last(A).recv(JSON.stringify(['EVENT', subId, big]) + ' '.repeat(MAX_FRAME));
    last(A).recv('not json');
    last(A).recv('{"an":"object"}');
    last(A).onmessage?.({ data: new Uint8Array(4) });
    last(A).recv(['NOTICE', 'slow down']);
    last(A).recv(['CLOSED', 'someone-else', 'error: shutting down']);
    last(A).recv(['OK', 'f'.repeat(64), true, '']);
    expect(got).toEqual([]);
    last(A).recv(['EVENT', subId, good]);
    expect(got).toEqual([good.id]);
    sub();
    expect(last(A).of('CLOSE')).toEqual([['CLOSE', subId]]);
    last(A).recv(['EVENT', subId, ev()]);
    expect(got).toEqual([good.id]);
    t.close();
  });

  it('drops a forged copy that arrives first, still delivers the real event, and hands it over frozen', () => {
    const t = make([A, B]);
    const got: NostrEvent[] = [];
    t.subscribe([relayPk], (e) => got.push(e));
    last(A).open();
    last(B).open();
    const subId = last(A).of('REQ')[0]![1];
    const subB = last(B).of('REQ')[0]![1];
    const real = ev();
    last(A).recv(['EVENT', subId, { ...real, content: 'swapped by the relay' }]);
    last(B).recv(['EVENT', subB, real]);
    last(A).recv(['EVENT', subId, { ...real, content: 'swapped again' }]);
    expect(got.map((e) => e.content)).toEqual([real.content]);
    expect(Object.isFrozen(got[0])).toBe(true);
    expect(Object.isFrozen(got[0]!.tags)).toBe(true);
    expect(Object.isFrozen(got[0]!.tags[0])).toBe(true);
    expect(verifyEvent(got[0])).toBe(true);
    t.close();
  });

  it('keeps going when a listener throws, and dedupes per subscription, not globally', () => {
    const t = make([A]);
    const second: string[] = [];
    t.subscribe([relayPk], () => {
      throw new Error('listener bug');
    });
    t.subscribe([relayPk], (e) => second.push(e.id));
    last(A).open();
    const [s1, s2] = last(A).of('REQ').map((m) => m[1]);
    expect(s1).not.toBe(s2);
    const e1 = ev();
    expect(() => last(A).recv(['EVENT', s1, e1])).not.toThrow();
    last(A).recv(['EVENT', s2, e1]);
    last(A).recv(['EVENT', s2, e1]);
    expect(second).toEqual([e1.id]);
    t.close();
  });

  it('queues a publish until the socket opens and counts OK true, all answered', async () => {
    const t = make();
    const e = ev();
    let result: number | undefined;
    void t.publish(e).then((n) => (result = n));
    expect(last(A).of('EVENT')).toEqual([]);
    last(A).open();
    last(B).open();
    expect(last(A).of('EVENT')).toEqual([['EVENT', e]]);
    expect(last(B).of('EVENT')).toEqual([['EVENT', e]]);
    last(A).recv(['OK', e.id, true, '']);
    await vi.advanceTimersByTimeAsync(0);
    expect(result).toBeUndefined();
    last(B).recv(['OK', e.id, true, 'duplicate: already have it']);
    await vi.advanceTimersByTimeAsync(0);
    expect(result).toBe(2);
    t.close();
  });

  it('resolves after the timeout with the OKs so far: one true, one false, one silent', async () => {
    const t = make([A, B, C], 5000);
    const e = ev();
    let result: number | undefined;
    void t.publish(e).then((n) => (result = n));
    for (const u of [A, B, C]) last(u).open();
    last(A).recv(['OK', e.id, true, '']);
    last(B).recv(['OK', e.id, false, 'blocked: no']);
    last(B).recv(['OK', e.id, true, '']); // a second answer from the same relay doesn't count
    await vi.advanceTimersByTimeAsync(4999);
    expect(result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(result).toBe(1);
    t.close();
  });

  it('resolves 0 for an invalid event, and shares one result for the same event twice', async () => {
    const t = make([A]);
    expect(await t.publish({ ...ev(), sig: '00'.repeat(64) })).toBe(0);
    const e = ev();
    const p1 = t.publish(e);
    const p2 = t.publish(e);
    last(A).open();
    expect(last(A).of('EVENT')).toHaveLength(1);
    last(A).recv(['OK', e.id, true, '']);
    expect(await p1).toBe(1);
    expect(await p2).toBe(1);
    t.close();
  });

  it('reconnects after a drop and asks again for its subscriptions and unacknowledged events', async () => {
    const t = make([A]);
    const got: string[] = [];
    t.subscribe([relayPk], (e) => got.push(e.id));
    last(A).open();
    const subId = last(A).of('REQ')[0]![1];
    const e1 = ev();
    last(A).recv(['EVENT', subId, e1]);
    const pending = ev();
    let result: number | undefined;
    void t.publish(pending).then((n) => (result = n));
    last(A).drop();
    expect(t.status()).toEqual([{ url: A, up: false }]);
    await vi.advanceTimersByTimeAsync(999);
    expect(sockets(A)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sockets(A)).toHaveLength(2);
    last(A).open();
    // Asked again under a new id: the relay can't tie the new connection to the old one by it.
    expect(last(A).of('REQ')).toEqual([['REQ', expect.stringMatching(/^[0-9a-f]{16}$/), { kinds: [30078], authors: [relayPk], limit: 1000 }]]);
    const again = last(A).of('REQ')[0]![1];
    expect(again).not.toBe(subId);
    expect(last(A).of('EVENT')).toEqual([['EVENT', pending]]);
    last(A).recv(['OK', pending.id, true, '']);
    await vi.advanceTimersByTimeAsync(0);
    expect(result).toBe(1);
    const e2 = ev();
    last(A).recv(['EVENT', again, e1]);
    last(A).recv(['EVENT', again, e2]);
    expect(got).toEqual([e1.id, e2.id]);
    t.close();
  });

  it('backs off 1, 2, 4, 8, 16, then 30 s while a relay stays down, and 1 s again only after a session that stayed up', async () => {
    expect(BACKOFF_S).toEqual([1, 2, 4, 8, 16, 30]);
    const t = make([A]);
    t.subscribe([relayPk], () => {});
    const waits: number[] = [];
    for (let i = 0; i < 8; i++) {
      const before = sockets(A).length;
      last(A).drop();
      let waited = 0;
      while (sockets(A).length === before) {
        await vi.advanceTimersByTimeAsync(500);
        waited += 500;
      }
      waits.push(waited / 1000);
    }
    expect(waits).toEqual([1, 2, 4, 8, 16, 30, 30, 30]);
    // A relay that answers and hangs up at once doesn't reset it: it is not redialed every second.
    last(A).open();
    last(A).recv(['EOSE', last(A).of('REQ')[0]![1]]);
    last(A).drop();
    await vi.advanceTimersByTimeAsync(29_999);
    expect(sockets(A)).toHaveLength(9);
    await vi.advanceTimersByTimeAsync(1);
    expect(sockets(A)).toHaveLength(10);
    // A session that stayed up 30 s does.
    last(A).open();
    await vi.advanceTimersByTimeAsync(30_000);
    last(A).drop();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets(A)).toHaveLength(11);
    t.close();
  });

  it('gives up on a socket that never opens, and treats a constructor that throws as a failed connection', async () => {
    FakeWS.throwFor.add(B);
    const t = make([A, B]);
    t.subscribe([relayPk], () => {});
    expect(sockets(A)).toHaveLength(1);
    expect(sockets(B)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sockets(A)[0]!.closedByClient).toBe(true);
    // B failed at 0, 1, 3 and 7 s; its next try is at 15 s. A's second socket comes 1 s after the timeout.
    FakeWS.throwFor.clear();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sockets(A)).toHaveLength(2);
    expect(sockets(B)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(sockets(B)).toHaveLength(1);
    t.close();
  });

  it('does not reconnect a relay with nothing left to do', async () => {
    const t = make([A]);
    const e = ev();
    const p = t.publish(e);
    last(A).open();
    last(A).recv(['OK', e.id, true, '']);
    expect(await p).toBe(1);
    last(A).drop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets(A)).toHaveLength(1);
    // The next publish opens it again.
    void t.publish(ev());
    expect(sockets(A)).toHaveLength(2);
    t.close();
  });

  it('close() shuts every socket, stops reconnecting and settles pending publishes', async () => {
    const t = make([A, B]);
    const onStatus = vi.fn();
    t.onStatus(onStatus);
    const got: string[] = [];
    t.subscribe([relayPk], (e) => got.push(e.id));
    last(A).open();
    last(B).open();
    const e = ev();
    let result: number | undefined;
    void t.publish(e).then((n) => (result = n));
    last(A).recv(['OK', e.id, true, '']);
    const subId = last(A).of('REQ')[0]![1];
    const a = last(A);
    last(B).drop();
    t.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(result).toBe(1);
    expect(a.closedByClient).toBe(true);
    expect(t.status()).toEqual([
      { url: A, up: false },
      { url: B, up: false },
    ]);
    expect(onStatus).toHaveBeenCalled();
    const count = FakeWS.all.length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(FakeWS.all).toHaveLength(count);
    a.recv(['EVENT', subId, ev()]);
    a.drop();
    expect(got).toEqual([]);
    expect(await t.publish(ev())).toBe(0);
    expect(t.subscribe([relayPk], () => {})).toBeTypeOf('function');
    expect(FakeWS.all).toHaveLength(count);
  });

  it('ignores an empty or malformed author list', () => {
    const t = make([A]);
    t.subscribe([], () => {});
    t.subscribe(['not-hex'], () => {});
    expect(FakeWS.all).toHaveLength(0);
    t.close();
  });

  /** An event with a correct id and a junk signature: it passes every cheap check and fails only the Schnorr one. */
  const forged = (i: number): NostrEvent => {
    const u: UnsignedEvent = { pubkey: relayPk, created_at: 1_760_000_000 + i, kind: CHAT_KIND, tags: [['d', i.toString(16).padStart(32, '0')]], content: 'eA==' };
    return { ...u, id: eventId(u), sig: 'ab'.repeat(64) };
  };

  it('cuts off a relay that floods forged events after STRIKES_MAX, without checking the rest, and keeps it off for ten minutes', async () => {
    const t = make([A, B]);
    const got: string[] = [];
    t.subscribe([relayPk], (e) => got.push(e.id));
    last(A).open();
    last(B).open();
    const [sA, sB] = [last(A).of('REQ')[0]![1], last(B).of('REQ')[0]![1]];
    const flood = Array.from({ length: 2000 }, (_, i) => ['EVENT', sA, forged(i)]);
    const a = last(A);
    const t0 = performance.now();
    for (const f of flood) a.recv(f);
    const ms = performance.now() - t0;
    expect(got).toEqual([]);
    expect(a.closedByClient).toBe(true);
    expect(STRIKES_MAX).toBe(20);
    // 2,000 signature checks take seconds; 20 take a few dozen milliseconds.
    expect(ms).toBeLessThan(1500);
    expect(t.status()).toEqual([
      { url: A, up: false },
      { url: B, up: true },
    ]);
    // The other relay carries on.
    const good = ev();
    last(B).recv(['EVENT', sB, good]);
    expect(got).toEqual([good.id]);
    // A publish doesn't cut the penalty short.
    void t.publish(ev());
    expect(sockets(A)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(PENALTY_MS - 1);
    expect(sockets(A)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sockets(A)).toHaveLength(2);
    t.close();
  });

  it('counts a repeated forged event as a strike, and the same id with its real signature still gets through', () => {
    const t = make([A, B]);
    const got: string[] = [];
    t.subscribe([relayPk], (e) => got.push(e.id));
    last(A).open();
    last(B).open();
    const [sA, sB] = [last(A).of('REQ')[0]![1], last(B).of('REQ')[0]![1]];
    const real = ev();
    const fake = { ...real, sig: 'ab'.repeat(64) };
    for (let i = 0; i < STRIKES_MAX - 1; i++) last(A).recv(['EVENT', sA, fake]);
    expect(last(A).closedByClient).toBe(false);
    last(B).recv(['EVENT', sB, real]);
    expect(got).toEqual([real.id]);
    last(A).recv(['EVENT', sA, { ...forged(99_999) }]);
    expect(last(A).closedByClient).toBe(true);
    t.close();
  });

  it('a relay that accepts, answers and hangs up is not redialed every second', async () => {
    const t = make([A]);
    t.subscribe([relayPk], () => {});
    let handled = 0;
    for (let ms = 0; ms < 60_000; ms += 100) {
      for (const w of sockets(A).slice(handled)) {
        w.open();
        w.recv(['EOSE', w.of('REQ')[0]![1]]);
        w.drop();
        handled++;
      }
      await vi.advanceTimersByTimeAsync(100);
    }
    // Opened at 0, 1, 3, 7, 15, 31 s: six in a minute, not sixty.
    expect(sockets(A).length).toBeLessThanOrEqual(7);
    t.close();
  });

  it('a publish while a relay waits out its backoff connects at once, and so does coming back online', async () => {
    const handlers: (() => void)[] = [];
    vi.stubGlobal('addEventListener', (type: string, f: () => void) => type === 'online' && handlers.push(f));
    vi.stubGlobal('removeEventListener', () => {});
    try {
      const t = make([A]);
      t.subscribe([relayPk], () => {});
      // Down for a while: the next try is 30 s away.
      for (let i = 0; i < 6; i++) {
        const before = sockets(A).length;
        last(A).drop();
        while (sockets(A).length === before) await vi.advanceTimersByTimeAsync(500);
      }
      last(A).drop();
      const e = ev();
      void t.publish(e);
      expect(sockets(A)).toHaveLength(8);
      last(A).open();
      expect(last(A).of('EVENT')).toEqual([['EVENT', e]]);
      // The network drops again; the 'online' event redials without waiting.
      last(A).drop();
      expect(sockets(A)).toHaveLength(8);
      expect(handlers).toHaveLength(1);
      handlers[0]!();
      expect(sockets(A)).toHaveLength(9);
      t.close();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('probes a silent relay, and reopens the socket when the probe goes unanswered', async () => {
    const t = make([A]);
    t.subscribe([relayPk], () => {});
    last(A).open();
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1);
    expect(last(A).of('REQ')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    const probe = last(A).of('REQ')[1]!;
    expect(probe[2]).toEqual({ ids: [expect.stringMatching(/^[0-9a-f]{64}$/)], limit: 1 });
    // Answered: the socket stays, and the probe is closed.
    last(A).recv(['EOSE', probe[1]]);
    expect(last(A).of('CLOSE')).toEqual([['CLOSE', probe[1]]]);
    await vi.advanceTimersByTimeAsync(PROBE_MS);
    expect(sockets(A)).toHaveLength(1);
    expect(t.status()).toEqual([{ url: A, up: true }]);
    // Silent: the next probe gets no answer, so the socket counts as dead and is reopened.
    await vi.advanceTimersByTimeAsync(IDLE_MS - PROBE_MS);
    expect(last(A).of('REQ')).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(PROBE_MS);
    expect(last(A).closedByClient).toBe(true);
    expect(t.status()).toEqual([{ url: A, up: false }]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets(A)).toHaveLength(2);
    t.close();
  });

  it('asks again after the relay ends a subscription (CLOSED), and counts the relay as down meanwhile', async () => {
    const t = make([A]);
    const got: string[] = [];
    t.subscribe([relayPk], (e) => got.push(e.id));
    last(A).open();
    const s1 = last(A).of('REQ')[0]![1];
    last(A).recv(['CLOSED', s1, 'rate-limited: slow down']);
    expect(t.status()).toEqual([{ url: A, up: false }]);
    last(A).recv(['EVENT', s1, ev()]);
    expect(got).toEqual([]);
    await vi.advanceTimersByTimeAsync(4999);
    expect(last(A).of('REQ')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    const s2 = last(A).of('REQ')[1]![1];
    expect(s2).not.toBe(s1);
    last(A).recv(['EOSE', s2]);
    expect(t.status()).toEqual([{ url: A, up: true }]);
    const e = ev();
    last(A).recv(['EVENT', s2, e]);
    expect(got).toEqual([e.id]);
    t.close();
  });

  it('pages back with until when a relay may have cut its history short, and reports when each relay has sent everything', () => {
    const t = make([A, B]);
    const got: string[] = [];
    const done: string[] = [];
    const live: boolean[] = [];
    t.subscribe(
      [relayPk],
      (e, isLive) => {
        got.push(e.id);
        live.push(isLive);
      },
      { onHistory: (url) => done.push(url) },
    );
    last(A).open();
    last(B).open();
    const [sA, sB] = [last(A).of('REQ')[0]![1], last(B).of('REQ')[0]![1]];
    const all = Array.from({ length: PAGE_MIN + 15 }, () => ev());
    // A caps its answer at PAGE_MIN: the newest ones, newest first.
    for (const e of all.slice(15).reverse()) last(A).recv(['EVENT', sA, e]);
    last(A).recv(['EOSE', sA]);
    expect(done).toEqual([]);
    const page = last(A).of('REQ')[1]!;
    expect(page[2]).toEqual({ kinds: [30078], authors: [relayPk], limit: 1000, until: all[15]!.created_at });
    // The page before: everything up to and including that second.
    for (const e of all.slice(0, 16).reverse()) last(A).recv(['EVENT', page[1], e]);
    last(A).recv(['EOSE', page[1]]);
    expect(last(A).of('CLOSE')).toEqual([['CLOSE', page[1]]]);
    expect(done).toEqual([A]);
    expect(new Set(got).size).toBe(all.length);
    expect(live.every((x) => !x)).toBe(true);
    // B holds three events: no extra request.
    for (const e of all.slice(-3)) last(B).recv(['EVENT', sB, e]);
    last(B).recv(['EOSE', sB]);
    expect(last(B).of('REQ')).toHaveLength(1);
    expect(done).toEqual([A, B]);
    // After its history, a relay's events are live.
    const fresh = ev();
    last(B).recv(['EVENT', sB, fresh]);
    expect(live.at(-1)).toBe(true);
    t.close();
  });
});
