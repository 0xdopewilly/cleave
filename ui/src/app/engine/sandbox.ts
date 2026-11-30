// Sandbox engine: the real compiled Cleave contract, run in the browser with
// compact-runtime. The circuits and asserts are the ones that run on Midnight,
// but there are no proofs and no chain, and every seat's device lives in this tab.
// SPDX-License-Identifier: Apache-2.0

import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import {
  Contract,
  emptyPrivateState,
  ledger as decodeLedger,
  type Ledger,
  type CleavePrivateState,
  witnesses,
} from '../../../../contract/index';
import * as M from '../../../../src/cleave';
import { encodeProfile, profileProblems, type Profile } from '../../../../src/profile';
import { noteProblems, pairNotes, sealNote, type Note } from '../../../../src/note';
import { MemoryFileHost, openFile, sealFile, toAttachment, type Attachment, type FileRef } from '../../../../src/file';
import { ROOM_CAST, ROOM_NOTES, ROOM_SEEDS } from '../../../../src/room-public';
import { chatKeys, chatProblems, sealChat, type ChatKeys } from '../../../../src/chat';
import { MemoryBus, MemoryTransport } from '../../../../src/relay';
import { fileDigest, hasStampCircuit, isStampHex, pairStamps, prepareStamp, stampArgs, stampKeyHex, stampProblem } from '../../../../src/stamp';
import { Sim } from '../../../../src/test/sim';
import { KeyCache, fastLedger, snapshot, type Snap, type SnapPart } from './keycache';
import { ChatBook, emptyThread, memorySeen } from './chatbook';
import type { ChatThread, CircuitName, DirectoryRow, Engine, EngineView, FeedItem, PairInfo, Person, SealStage, StampMark, StampStatus } from './types';

type CleaveSim = Sim<Contract<CleavePrivateState>, CleavePrivateState, Ledger>;

/** A key this tab holds. Its public profile is read back from the ledger, never cached here. */
interface Seat {
  handle: string;
  sk: bigint;
  pk: JubjubPoint;
  ps: CleavePrivateState;
}

/** The ledger fields each circuit writes, from contract/cleave.compact. After a call, only these are re-read. */
const WRITES: Record<CircuitName, readonly SnapPart[]> = {
  admit: ['directory', 'profiles', 'counts'],
  setProfile: ['profiles'],
  signal: ['inbox', 'spent', 'responses', 'counts'],
  respond: ['responses'],
  confirm: ['matches', 'counts'],
  leaveNote: ['notes'],
  stamp: ['notes'],
};

/** Members that exist for testing and stay out of the directory. */
const HIDDEN = new Set(['probe']);
/**
 * Who seals for a newcomer: about half the cast, picked once per browser tab so the room behaves the same after
 * "Start over". Members open to hiring always do (their teams are looking), members open to co-founding usually do,
 * everyone else sometimes. The rest never do, so sealing for them shows the other half of the story: nothing happens.
 */
const ADMIRER_SHARE = 0.5;
/** Always among the admirers, and the first to seal: the Sandbox's tip names it. */
const FIRST_ADMIRER = 'acme';
/** When each admirer seals, in ms after you join: quick at first so the count visibly rises, then further apart. */
const ADMIRER_DELAYS = [2400, 5200, 8400, 12_000, 16_000, 20_500, 25_500, 31_000, 37_000, 43_500, 50_500, 58_000, 66_000, 74_500, 83_500];
/** Where the tab's admirer seed is kept, so a reload or "Start over" in the same tab picks the same people. */
const SALT_KEY = 'cleave-sandbox-salt';
/** How long a cast member takes to post their note after a match with you. */
const REPLY_MS = 3200;
/** How long a cast member takes to answer a message: 1.5 to 3 s. */
const CHAT_REPLY_MS = [1500, 3000] as const;
/** Cast answers per conversation per page load. After that they let you talk. */
const CHAT_REPLIES_MAX = 2;
const HOUR = 3_600_000;

/**
 * Conversations the seeded matches already had, after their notes: real messages, sealed with each
 * pair's key and stored on the in-tab relay when the room starts. `ago` is how long before now.
 */
const SEED_CHATS: readonly { from: string; to: string; ago: number; text: string; brief?: boolean }[] = [
  { from: 'bob', to: 'carol', ago: 23 * HOUR, text: 'Thursday at 4pm works. Lisbon and Dublin share a clock, so no time zone maths for once.' },
  { from: 'carol', to: 'bob', ago: 22.6 * HOUR, text: 'Good. Could you bring the reveal flow as it is today? Rough is fine. I’d rather see the real thing than a cleaned-up version.' },
  { from: 'bob', to: 'carol', ago: 3.8 * HOUR, text: 'Will do. Two screens and the error state.\nFair warning: I wrote the error copy myself.' },
  { from: 'quietledger', to: 'paolo', ago: 20 * HOUR, text: 'Tuesday at 10:00 Nairobi time, so 15:00 in Manila? The role brief is attached. It covers the stack and the 4-day week.', brief: true },
  { from: 'paolo', to: 'quietledger', ago: 19.4 * HOUR, text: 'Tuesday at 15:00 works. I read the brief. Is the Android app React Native today, or Kotlin?' },
  { from: 'quietledger', to: 'paolo', ago: 2.4 * HOUR, text: 'React Native, with a native module for the prover. That module is the part we need help with.' },
];

/** What a cast member writes back, first and second time. A member open to hiring sends its role brief with the first. */
const CAST_CHAT: Record<string, readonly [string, string]> = {
  acme: [
    'Thanks for writing. Would Thursday at 15:00 CET work for a first call, 30 minutes? The role brief is attached, so you can read it before.',
    'Good. I’ll send a call link here on Wednesday. Questions about the proof pipeline are welcome before then.',
  ],
  quietledger: ['Thanks. Could we do 30 minutes on Tuesday at 10:00 Nairobi time? Our role brief is attached.', 'Great. I’ll send a call link here on Monday.'],
  bob: ['Thanks. Mornings Dublin time are easiest for me this week.', 'Works for me. I’ll keep that slot free.'],
  carol: ['Thanks for writing. I’m in Lisbon, so afternoons are best. What would you want to look at first?', 'That helps. I’ll bring the two flows I’m least sure about.'],
  paolo: ['Hey, thanks. I’m in Manila, UTC+8, so my evenings overlap with Europe.', 'Sounds good. I can share my test build if that’s useful.'],
  alice: ['Thanks for reaching out. What are you building? I’m in Toronto, so my mornings overlap with Europe.', 'Interesting. Send me the circuit you’re least sure about and I’ll read it first.'],
  dara: ['Thanks. Happy to talk. Could you tell me what you’ve shipped so far?', 'That’s useful. I’ll send a few times that work for me.'],
};
const CAST_CHAT_DEFAULT: readonly [string, string] = ['Thanks for the message. When suits you for a short call this week?', 'Sounds good. Send a time and I’ll confirm here.'];

const short = (u: Uint8Array) => M.toHex(u).slice(0, 4) + '…' + M.toHex(u).slice(-4);
const shortHex = (x: string) => `${x.slice(0, 4)}…${x.slice(-4)}`;
const fp = (p: JubjubPoint) => p.x.toString(16).padStart(8, '0').slice(0, 4) + '·' + p.y.toString(16).slice(-4);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Hands the main thread back for a moment: seeding the room is many transactions, and the page should stay responsive. */
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/** A number for this browser tab, kept in session storage when there is one (plain object types: this also runs under Node). */
function tabSalt(): number {
  const store = (globalThis as { sessionStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void } }).sessionStorage;
  try {
    const had = store?.getItem(SALT_KEY);
    if (had && /^\d{1,10}$/.test(had)) return Number(had) >>> 0;
  } catch {
    /* storage blocked: a fresh number below */
  }
  const s = crypto.getRandomValues(new Uint32Array(1))[0]!;
  try {
    store?.setItem(SALT_KEY, String(s));
  } catch {
    /* storage blocked: the number lasts as long as this engine */
  }
  return s;
}

/** FNV-1a over `salt:text`, as a number in [0, 1). */
function unit(salt: number, text: string): number {
  let h = 0x811c9dc5 ^ salt;
  for (const ch of `${salt}:${text}`) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 0x1_0000_0000;
}

/** Fills in missing fields, so a partial profile from a form never crashes the encoder. */
function normProfile(p: Partial<Profile> | undefined): Profile {
  return { headline: p?.headline ?? '', about: p?.about ?? '', link: p?.link ?? '', openTo: [...(p?.openTo ?? [])] };
}

/** The note a cast member sends back after matching with you. The contact is a reserved example address. */
const replyNote = (handle: string, withFile = false): Note => ({
  text: withFile ? 'Glad this is mutual. Our role brief is attached. Free for a call this week?' : 'Glad this is mutual. Free for a call this week?',
  contact: `${handle}@example.com`,
});

/** A stand-in ref, so noteProblems() can check the text and contact of a note whose file isn't sealed yet. */
const pendingRef = (a: Attachment): FileRef => ({ ref: '0'.repeat(32), kind: a.kind, kb: Math.max(1, Math.ceil(a.bytes.length / 1024)) });

/** Characters Helvetica's WinAnsiEncoding has outside ASCII (typographic marks; Latin-1 maps to itself). */
const WIN_ANSI: Record<string, number> = { '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '–': 0x96, '—': 0x97, '…': 0x85 };

/** A PDF string body: ASCII as is, WinAnsi characters as octal escapes, anything else as '?'. The result is pure ASCII. */
function pdfText(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === '(' || ch === ')' || ch === '\\') out += `\\${ch}`;
    else if (c >= 0x20 && c < 0x7f) out += ch;
    else {
      const w = WIN_ANSI[ch] ?? (c >= 0xa0 && c <= 0xff ? c : undefined);
      out += w === undefined ? '?' : `\\${w.toString(8).padStart(3, '0')}`;
    }
  }
  return out;
}

function wrap(s: string, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const w of s.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + w.length > max) {
      lines.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * A one-page role brief, written by hand as a minimal PDF 1.4: catalog, pages, one page, Helvetica and
 * Helvetica-Bold, one content stream, and an xref table with exact byte offsets. Everything is ASCII,
 * so string length is byte length. A few hundred bytes, so a hiring member's reply exercises the real file path.
 */
function rolePdf(handle: string, p: Profile): Uint8Array {
  const ops: string[] = [];
  let y = 712;
  const line = (font: 'F1' | 'F2', size: number, gray: number, text: string, after: number) => {
    ops.push(`BT /${font} ${size} Tf ${gray} g 72 ${y} Td (${pdfText(text)}) Tj ET`);
    y -= after;
  };
  line('F2', 20, 0.08, 'Role brief', 22);
  line('F1', 12, 0.3, p.headline || `@${handle}`, 16);
  ops.push(`0.82 G 0.6 w 72 ${y} m 540 ${y} l S`);
  y -= 26;
  for (const l of wrap(p.about, 82)) line('F1', 11, 0.12, l, 16);
  y -= 10;
  line('F1', 11, 0.12, `To apply, reply to our note in Cleave or write to ${handle}@example.com.`, 16);
  if (p.link) line('F1', 11, 0.12, `More about the team: ${p.link}`, 16);
  y = 64;
  line('F1', 8.5, 0.5, 'Cleave Sandbox demo file. Sealed for your match and opened on your device.', 0);
  const stream = ops.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    `<< /Title (Role brief, @${pdfText(handle)}) /Producer (Cleave Sandbox) >>`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

/** What one transaction added to the public ledger, labelled by what each byte string is. */
function gained(a: Snap, b: Snap): FeedItem['bits'] {
  const bits: FeedItem['bits'] = [];
  const add = (label: string, hex: string) => bits.push({ label, hex: shortHex(hex) });
  for (const x of b.inbox.keys()) if (!a.inbox.has(x)) add('envelope', x);
  for (const x of b.spent) if (!a.spent.has(x)) add('nullifier', x);
  for (const x of b.responses) if (!a.responses.has(x)) add('response', x);
  for (const x of b.matches) if (!a.matches.has(x)) add('match id', x);
  // Notes and stamps share the notes map: a stamp's value is the fixed marker, never a note's ciphertext.
  for (const [k, v] of b.notes)
    if (!a.notes.has(k)) {
      if (isStampHex(v)) {
        add('stamp index', k);
        add('stamp marker (fixed)', v);
      } else {
        add('note index', k);
        add(`ciphertext (${v.length / 2} B)`, v);
      }
    }
  for (const [k, v] of b.profiles)
    if (a.profiles.get(k) !== v) {
      add('profile key', k);
      add('profile (public)', v);
    }
  return bits;
}

export class SandboxEngine implements Engine {
  private sim!: CleaveSim;
  private seats = new Map<string, Seat>();
  private me = '';
  /** The seat the person made with join(). Cast replies go to it. */
  private user = '';
  private joined = false;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private listeners = new Set<() => void>();
  /** The public feed, with the seat that made each move. Which ones are "yours" depends on the seat you're in. */
  private feed: (Omit<FeedItem, 'mine'> & { author: string | null })[] = [];
  private block = 1_204_310;
  private feedId = 0;
  private busy = false;
  private busyCount = 0;
  private ready = false;
  /** Bumped on reset, so timers from the old room never touch the new one. */
  private gen = 0;
  /** One transaction at a time, like a chain: calls never interleave on the simulated state. */
  private lock: Promise<unknown> = Promise.resolve();
  /** On-device note drafts, per seat and target. They are never published by themselves. */
  private drafts = new Map<string, Note>();
  /** On-device draft files, keyed like the note drafts. Sealed and hosted only when the note is sent after a match. */
  private draftFiles = new Map<string, Attachment>();
  /** The Sandbox's file host: sealed blobs by ref, in this tab. Same size rule as the real one; it survives seat switches. */
  private files = new MemoryFileHost();
  /** Cast members already scheduled to answer a match with a note. */
  private replies = new Set<string>();
  private adminSecret = crypto.getRandomValues(new Uint8Array(32));
  /** Hashes and DH points the view reads on every render, computed once per key. */
  private keys = new KeyCache();
  /** The Sandbox's relay: in this tab, shared by every seat, so sitting in either seat shows the same thread with real crypto. */
  private bus = new MemoryBus();
  private relay = new MemoryTransport({ bus: this.bus, latencyMs: 60 });
  /** Each seat's conversations, made the first time the seat is used. */
  private books = new Map<string, ChatBook>();
  /** Pair keys for messages the cast writes, by "from>to". */
  private castKeys = new Map<string, Promise<ChatKeys>>();
  /** Cast answers so far, per conversation. */
  private chatReplies = new Map<string, number>();
  /** Per "from>to", the cast member's replies in order: each waits for the one before it. */
  private castQueue = new Map<string, Promise<void>>();
  /** Per "from>to", the highest message number the cast member's device has used. */
  private castSeq = new Map<string, number>();
  /** The public ledger as of the last transaction. Every change goes through run(), so it is the next call's "before". */
  private snap: Snap | null = null;
  private view: EngineView;
  /** Where each stamp landed, by stamp key hex. The Sandbox runs every transaction, so it always knows. */
  private stampBlocks = new Map<string, StampMark>();
  /** SHA-256 of each file hashed, by its bytes, so a file is hashed once. */
  private digests = new WeakMap<Uint8Array, Promise<Uint8Array>>();
  /** How long the last init() took to build and seed the room, in ms. */
  initMs = 0;
  /** True while init() seeds the room: every transaction then yields to the page before the next. */
  private seeding = false;
  /** This tab's seed for who seals for a newcomer. */
  private salt = tabSalt();

  constructor() {
    this.view = this.computeView();
  }

  async init(): Promise<void> {
    const t0 = performance.now();
    this.ready = false;
    this.feed = [];
    this.seats.clear();
    this.drafts.clear();
    this.draftFiles.clear();
    this.files.blobs.clear();
    this.replies.clear();
    this.stampBlocks.clear();
    this.keys = new KeyCache();
    this.snap = null;
    // A fresh relay with nothing on it: the old room's messages go with the old room.
    for (const b of this.books.values()) b.dispose();
    this.books.clear();
    this.castKeys.clear();
    this.chatReplies.clear();
    this.castQueue.clear();
    this.castSeq.clear();
    this.relay.close();
    this.bus = new MemoryBus();
    this.relay = new MemoryTransport({ bus: this.bus, latencyMs: 60 });
    this.seeding = true;
    await tick();
    this.sim = (await Sim.deploy({
      contract: new Contract<CleavePrivateState>(witnesses),
      ledger: decodeLedger,
      privateState: this.adminState(),
    })) as CleaveSim;
    // Everyone in the cast is admitted with their public profile, as on Preview.
    for (const m of ROOM_CAST) {
      if (this.seats.has(m.handle)) continue;
      const id = M.newIdentity();
      this.sim.privateState = this.adminState();
      await this.run('admit', null, () => this.sim.call('admit', M.handleBytes(m.handle), id.publicKey, encodeProfile(normProfile(m.profile))));
      this.seats.set(m.handle, { handle: m.handle, sk: id.secretKey, pk: id.publicKey, ps: { ...emptyPrivateState(), secretKey: id.secretKey } });
    }
    // A room that has been alive for a while: the seeded seals, then every member's client syncs,
    // so the pairs that sealed for each other are recorded matches. Then they leave each other notes.
    for (const [from, to] of ROOM_SEEDS) await this.signalRaw(from, to);
    await this.syncAll();
    for (const n of ROOM_NOTES) {
      const a = this.seats.get(n.from);
      const b = this.seats.get(n.to);
      if (a && b) await this.leaveNoteRaw(a, b, n.note);
    }
    await this.seedChats();
    this.seeding = false;
    this.initMs = Math.round(performance.now() - t0);
    this.ready = true;
    this.emit();
  }

  /** The public ledger as plain JS sets, current as of the last transaction. */
  private idx(): Snap {
    return (this.snap ??= snapshot(this.sim.ledger()));
  }

  /** The ledger for the SDK's scans, with lookups answered from idx() instead of WASM queries. */
  private fast(): Ledger {
    return fastLedger(this.sim.ledger(), this.idx());
  }

  private adminState(): CleavePrivateState {
    return { ...emptyPrivateState(), adminSecret: this.adminSecret };
  }

  /** Runs `fn` after every earlier operation has finished. */
  private locked<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn, fn);
    this.lock = run.catch(() => undefined);
    return run;
  }

  /** Runs one transaction, then records what the public ledger gained. */
  private async run(circuit: CircuitName, author: string | null, fn: () => Promise<unknown>) {
    const before = this.idx();
    // A failed call throws here and leaves the state as it was, so `snap` stays right.
    await fn();
    const after = snapshot(this.sim.ledger(), before, WRITES[circuit]);
    this.snap = after;
    const bits = gained(before, after);
    this.block += 1 + ((Math.random() * 3) | 0);
    this.feed = [{ id: ++this.feedId, block: this.block, circuit, bits, author }, ...this.feed].slice(0, 40);
    if (this.seeding) await tick();
  }

  private async act(seat: Seat, prepared: CleavePrivateState, circuit: 'signal' | 'respond' | 'confirm') {
    this.sim.privateState = prepared;
    await this.run(circuit, seat.handle, () => this.sim.call(circuit));
    seat.ps = { ...prepared, call: undefined };
  }

  /** A seal from one seat to another. Seeds that don't fit (unknown handle, repeat, no slots) are skipped. */
  private async signalRaw(from: string, to: string) {
    const a = this.seats.get(from);
    const b = this.seats.get(to);
    if (!a || !b || a === b) return;
    const s = this.idx();
    if (this.keys.sealed(s, a, b.pk) || this.keys.slotsLeft(s, a) === 0) return;
    await this.act(a, M.prepareSignal(a.ps, this.fast(), b.pk), 'signal');
  }

  /** The real leaveNote circuit: the note is encrypted for the pair, then stored at the pair's note index. */
  private async leaveNoteRaw(author: Seat, to: Seat, note: Note) {
    const idx = this.idx();
    if (!this.keys.mutual(idx, author, to.pk) || this.keys.noteSent(idx, author, to.pk)) return;
    const cells = await sealNote(author.sk, to.pk, note);
    await this.run('leaveNote', author.handle, () => {
      this.sim.privateState = M.prepareNote(author.ps, to.pk);
      return this.sim.call('leaveNote', cells);
    });
  }

  /**
   * The real stamp circuit: `author` stamps the file with `digest` for the pair it shares with `to`, and the block is kept
   * (with `at` as its time: seeded stamps are dated in the past). Skipped, returning false, where the circuit would refuse.
   */
  private async stampRaw(author: Seat, to: Seat, digest: Uint8Array, at = Date.now()): Promise<boolean> {
    if (stampProblem(this.sim.ledger(), author.sk, to.pk, digest) !== null) return false;
    await this.run('stamp', author.handle, () => {
      this.sim.privateState = prepareStamp(author.ps, to.pk);
      return this.sim.call('stamp', ...stampArgs(digest));
    });
    this.stampBlocks.set(stampKeyHex(author.sk, to.pk, author.pk, digest), { block: this.block, at });
    return true;
  }

  /** SHA-256 of a file's plaintext, once per file. */
  private digest(file: Attachment): Promise<Uint8Array> {
    let p = this.digests.get(file.bytes);
    if (!p) {
      p = fileDigest(file.bytes);
      this.digests.set(file.bytes, p);
    }
    return p;
  }

  /** What each member's client does when it next comes online: confirm answered seals, answer new envelopes. */
  private async syncSeat(seat: Seat): Promise<void> {
    for (let round = 0; round < 64; round++) {
      if (seat.ps.outgoing.length === 0) return;
      const todo = M.pendingActions(this.fast(), seat.ps);
      if (todo.length === 0) return;
      const a = todo[0]!;
      try {
        if (a.kind === 'confirm') await this.act(seat, M.prepareConfirm(seat.ps, a.sig), 'confirm');
        else await this.act(seat, M.prepareRespond(seat.ps, this.fast(), a.sig), 'respond');
      } catch (e) {
        console.warn(`[cleave] sandbox sync for @${seat.handle} stopped:`, e);
        return;
      }
    }
  }

  private async syncAll() {
    for (const s of this.seats.values()) await this.syncSeat(s);
  }

  /** After `from` seals for `to`: the new envelope is only in `to`'s inbox, so only these two clients can owe a respond or confirm. */
  private async syncPair(to: Seat, from: Seat) {
    await this.syncSeat(to);
    await this.syncSeat(from);
  }

  /** After a match with your seat, the cast member's client posts its note a moment later, as a person would. */
  private scheduleReplies() {
    const you = this.seats.get(this.user);
    if (!this.joined || !you) return;
    const idx = this.idx();
    for (const s of this.seats.values()) {
      if (s === you || this.replies.has(s.handle) || !this.keys.mutual(idx, s, you.pk)) continue;
      this.replies.add(s.handle);
      // If you are sitting in their seat, the note is yours to write, not their client's.
      if (s.handle === this.me) continue;
      this.later(REPLY_MS, async () => {
        const idx = this.idx();
        if (this.me === s.handle || !this.keys.mutual(idx, s, you.pk) || this.keys.noteSent(idx, s, you.pk)) return;
        const { note, brief } = await this.castReply(s, you);
        // The sender stamps the file it attaches, so the other side can check it holds exactly that file.
        if (brief) await this.stampRaw(s, you, await this.digest(brief));
        await this.leaveNoteRaw(s, you, note);
      });
    }
  }

  /**
   * The note a cast member's client posts after a match. A member whose public profile is open to hiring
   * attaches a one-page role brief, sealed with the pair key and parked on the file host, as any member's file would be.
   */
  private async castReply(from: Seat, to: Seat): Promise<{ note: Note; brief?: Attachment }> {
    const profile = this.keys.profileOrEmpty(this.idx(), from.pk);
    if (!profile.openTo.includes('hire')) return { note: replyNote(from.handle) };
    try {
      const a = toAttachment(`${from.handle}-role.pdf`, rolePdf(from.handle, profile));
      const { blob, file } = await sealFile(from.sk, to.pk, a);
      if ((await this.files.put(blob)) !== file.ref) throw new Error('The file host stored something else.');
      return { note: { ...replyNote(from.handle, true), file }, brief: a };
    } catch (e) {
      console.warn(`[cleave] sandbox reply from @${from.handle} goes without its file:`, e);
      return { note: replyNote(from.handle) };
    }
  }

  // -- conversations

  /** The keys `from` writes to `to` with. */
  private pairKeys(from: Seat, to: Seat): Promise<ChatKeys> {
    const k = `${from.handle}>${to.handle}`;
    let p = this.castKeys.get(k);
    if (!p) {
      p = chatKeys(from.sk, to.pk);
      this.castKeys.set(k, p);
    }
    return p;
  }

  /** `seat`'s conversations. Every book reads from the same in-tab relay; only the seat you are in is shown. */
  private bookFor(seat: Seat): ChatBook {
    let b = this.books.get(seat.handle);
    if (!b) {
      b = new ChatBook({
        sk: seat.sk,
        transport: () => this.relay,
        ownsTransport: false,
        seen: memorySeen(),
        onChange: () => this.emit(),
        // The in-tab relay answers in milliseconds: history counts as read almost at once.
        quietMs: 250,
        maxWaitMs: 3000,
      });
      this.books.set(seat.handle, b);
    }
    return b;
  }

  /** A role brief, sealed for the pair and parked on the Sandbox's file host, as any member's file would be. */
  private async sealBrief(from: Seat, to: Seat): Promise<{ file: FileRef; att: Attachment } | undefined> {
    try {
      const a = toAttachment(`${from.handle}-role.pdf`, rolePdf(from.handle, this.keys.profileOrEmpty(this.idx(), from.pk)));
      const { blob, file } = await sealFile(from.sk, to.pk, a);
      if ((await this.files.put(blob)) !== file.ref) throw new Error('The file host stored something else.');
      return { file, att: a };
    } catch (e) {
      console.warn(`[cleave] sandbox message from @${from.handle} goes without its file:`, e);
      return undefined;
    }
  }

  /** The seeded matches' conversations, sealed with their pair keys and put straight on the relay. */
  private async seedChats() {
    const now = Date.now();
    const seqs = new Map<string, number>();
    for (const m of SEED_CHATS) {
      const a = this.seats.get(m.from);
      const b = this.seats.get(m.to);
      if (!a || !b || !this.keys.mutual(this.idx(), a, b.pk)) continue;
      const k = `${m.from}>${m.to}`;
      const seq = (seqs.get(k) ?? 0) + 1;
      seqs.set(k, seq);
      this.castSeq.set(k, seq);
      const brief = m.brief ? await this.sealBrief(a, b) : undefined;
      // The sender stamped the brief when it sent it.
      if (brief) await this.stampRaw(a, b, await this.digest(brief.att), Math.round(now - m.ago));
      this.bus.put(await sealChat(await this.pairKeys(a, b), { seq, at: Math.round(now - m.ago), text: m.text, ...(brief ? { file: brief.file } : {}) }));
    }
  }

  /**
   * The cast member's next message number to `to`, as their own device knows it: one more than any it used, or that
   * either side's thread shows (the person may have written from their seat). Taken when the message is written.
   */
  private castNext(from: Seat, to: Seat): number {
    const k = `${from.handle}>${to.handle}`;
    let n = this.castSeq.get(k) ?? 0;
    for (const m of this.books.get(to.handle)?.thread(from.handle).messages ?? []) if (m.from === 'them' && m.seq > n) n = m.seq;
    for (const m of this.books.get(from.handle)?.thread(to.handle).messages ?? []) if (m.from === 'me' && m.seq > n) n = m.seq;
    this.castSeq.set(k, n + 1);
    return n + 1;
  }

  /** A cast member writes to `to` from their own device: their key, their next message number. */
  private async castSay(from: Seat, to: Seat, text: string, brief: boolean) {
    const keys = await this.pairKeys(from, to);
    const b = brief ? await this.sealBrief(from, to) : undefined;
    if (b) {
      // The sender stamps the brief before sending it: a real stamp call, in turn with every other transaction.
      // Already stamped (the same brief came with their note): nothing to do.
      const d = await this.digest(b.att);
      if (await this.locked(() => this.stampRaw(from, to, d)).catch(() => false)) this.emit();
    }
    await this.relay.publish(await sealChat(keys, { seq: this.castNext(from, to), at: Date.now(), text, ...(b ? { file: b.file } : {}) }));
  }

  /**
   * After a message to a cast member, their client answers a moment later, at most twice per conversation per page
   * load. Not when they are the person's own seat, and not while the person sits in their seat: then it's theirs to write.
   */
  private castAnswer(from: Seat, to: Seat) {
    if (to.handle === this.user || !ROOM_CAST.some((c) => c.handle === to.handle)) return;
    const k = [from.handle, to.handle].sort().join('|');
    const n = this.chatReplies.get(k) ?? 0;
    if (n >= CHAT_REPLIES_MAX) return;
    this.chatReplies.set(k, n + 1);
    const lines = CAST_CHAT[to.handle] ?? CAST_CHAT_DEFAULT;
    const brief = n === 0 && this.keys.profileOrEmpty(this.idx(), to.pk).openTo.includes('hire');
    const gen = this.gen;
    const wait = CHAT_REPLY_MS[0] + Math.random() * (CHAT_REPLY_MS[1] - CHAT_REPLY_MS[0]);
    // A person answers in order: the second reply is written only after the first went out, so the lines never swap.
    const q = `${to.handle}>${from.handle}`;
    const next = (this.castQueue.get(q) ?? Promise.resolve())
      .then(async () => {
        await sleep(wait);
        if (gen !== this.gen || this.me === to.handle) return;
        await this.castSay(to, from, lines[n] ?? lines[1], brief);
      })
      .catch((e) => console.warn(`[cleave] sandbox answer from @${to.handle} failed:`, e));
    this.castQueue.set(q, next);
  }

  chatThread(handle: string): ChatThread {
    const me = this.joined ? this.seats.get(this.me) : undefined;
    return me ? this.bookFor(me).thread(handle) : emptyThread(handle);
  }

  async sendChat(handle: string, text: string, file?: Attachment, onStage?: (stage: string) => void): Promise<string | undefined> {
    const me = this.mySeat();
    const them = this.seats.get(handle);
    if (!them || them === me) throw new Error(`@${handle} is not in the room.`);
    if (!this.keys.mutual(this.idx(), me, them.pk)) throw new Error(`You and @${handle} haven’t matched. Conversations open after a match.`);
    // Checked from its bytes: a renamed or oversized file throws a sentence here, before anything is sealed.
    const a = file ? toAttachment(file.name, file.bytes) : undefined;
    const problems = chatProblems(text, a ? pendingRef(a) : undefined);
    if (problems.length) throw new Error(problems.join(' '));
    const book = this.bookFor(me);
    let ref: FileRef | undefined;
    if (a) {
      onStage?.('Sealing your file');
      const { blob, file: r } = await sealFile(me.sk, them.pk, a);
      onStage?.('Uploading the sealed file');
      await sleep(350);
      if ((await this.files.put(blob)) !== r.ref) throw new Error('The file host stored something else. Nothing was sent.');
      ref = r;
    }
    const id = await book.send(handle, text, ref);
    this.castAnswer(me, them);
    return id;
  }

  async retryChat(handle: string, id: string): Promise<void> {
    await this.bookFor(this.mySeat()).retry(handle, id);
  }

  markChatRead(handle: string): void {
    const me = this.joined ? this.seats.get(this.me) : undefined;
    if (me) this.bookFor(me).markRead(handle);
  }

  async openChatFile(handle: string, id: string): Promise<Attachment> {
    const me = this.mySeat();
    const them = this.seats.get(handle);
    if (!them || them === me) throw new Error(`@${handle} is not in the room.`);
    const m = this.bookFor(me).message(handle, id);
    if (!m) throw new Error('That message isn’t in this conversation.');
    if (!m.file) throw new Error('This message has no file attached.');
    const blob = await this.files.get(m.file.ref);
    if (!blob) throw new Error('The sealed file is no longer on the file host.');
    return openFile(me.sk, them.pk, m.from === 'me' ? me.pk : them.pk, blob, m.file);
  }

  private mySeat(): Seat {
    const me = this.joined ? this.seats.get(this.me) : undefined;
    if (!me) throw new Error('Join the room first.');
    return me;
  }

  private person(idx: Snap, s: Seat): Person {
    const profile = this.keys.profileOrEmpty(idx, s.pk);
    return { handle: s.handle, role: profile.headline, org: '', profile };
  }

  private computeView(): EngineView {
    const ready = this.ready && !!this.sim;
    if (!ready || !this.joined) {
      const l = ready ? this.idx() : null;
      const seats = [...this.seats.values()];
      return {
        ready,
        mode: 'sandbox',
        joined: false,
        me: this.me,
        seats: l ? seats.map((s) => this.person(l, s)) : [],
        directory: l
          ? seats.filter((s) => !HIDDEN.has(s.handle)).map((s) => ({ ...this.person(l, s), fp: fp(s.pk), isYou: false, youSealed: false, mutual: false }))
          : [],
        sealedForMe: 0,
        slotsLeft: M.SLOTS,
        matches: [],
        pairs: [],
        stats: l ? { members: l.members, signals: l.signals, matches: l.matchCount } : { members: 0, signals: 0, matches: 0 },
        feed: this.feedView(),
        block: this.block,
        busy: this.busy,
        stampLive: hasStampCircuit(),
      };
    }
    const l = this.idx();
    const me = this.seats.get(this.me)!;
    const directory: DirectoryRow[] = [...this.seats.values()]
      .filter((s) => s === me || !HIDDEN.has(s.handle))
      .map((s) => ({
        ...this.person(l, s),
        fp: fp(s.pk),
        isYou: s === me,
        youSealed: s !== me && this.keys.sealed(l, me, s.pk),
        mutual: s !== me && this.keys.mutual(l, me, s.pk),
      }));
    const matches = directory.filter((d) => d.mutual).map((d) => d.handle);
    const pairs: PairInfo[] = matches.map((h) => {
      const them = this.seats.get(h)!;
      return { handle: h, mineSent: this.keys.noteSent(l, me, them.pk), theirsIn: this.keys.noteIn(l, me, them.pk) };
    });
    // The seat's conversations follow its matches. Same pairs as last time: nothing happens.
    const book = this.bookFor(me);
    book.setPairs(new Map(matches.map((h) => [h, this.seats.get(h)!.pk])));
    const chatNet = book.net();
    return {
      ready: true,
      mode: 'sandbox',
      joined: true,
      me: this.me,
      seats: [...this.seats.values()].map((s) => this.person(l, s)),
      directory,
      sealedForMe: this.keys.admirers(l, me),
      slotsLeft: this.keys.slotsLeft(l, me),
      matches,
      pairs,
      myProfile: this.keys.profileOrEmpty(l, me.pk),
      stats: { members: l.members, signals: l.signals, matches: l.matchCount },
      feed: this.feedView(),
      block: this.block,
      busy: this.busy,
      chats: book.summaries(),
      ...(chatNet ? { chatNet } : {}),
      stampLive: hasStampCircuit(),
    };
  }

  /** Only the seat you are in can tell which moves are its own. */
  private feedView(): FeedItem[] {
    return this.feed.map(({ author, ...f }) => ({ ...f, mine: this.joined && author !== null && author === this.me }));
  }

  private emit() {
    this.view = this.computeView();
    this.listeners.forEach((l) => l());
  }

  getView = (): EngineView => this.view;

  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };

  /** Shows `busy` while `fn` runs, and runs it in turn with every other transaction. */
  private async busyWith<T>(fn: () => Promise<T>): Promise<T> {
    this.busyCount++;
    this.busy = true;
    this.emit();
    try {
      return await this.locked(fn);
    } finally {
      this.busy = --this.busyCount > 0;
      this.emit();
    }
  }

  /**
   * Your seat: a fresh key made in this tab and admitted by the room's operator with your public profile,
   * exactly as on Preview. Then the room comes alive around you: over the next minute about half the members quietly
   * seal for the newcomer. You see the count rise and never who, which is the whole point.
   */
  async join(handle: string, profile: Profile): Promise<void> {
    const h = handle.trim().replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9_.-]{2,24}$/.test(h)) throw new Error('Use 2–24 letters, numbers, dots, dashes or underscores.');
    if (!this.ready) throw new Error('The room is still loading. Try again in a moment.');
    if (this.seats.has(h) || HIDDEN.has(h)) throw new Error(`@${h} is taken in this room. Try another handle.`);
    const p = normProfile(profile);
    const problems = profileProblems(p);
    if (problems.length) throw new Error(problems.join(' '));
    const gen = this.gen;
    await this.busyWith(async () => {
      const id = M.newIdentity();
      await sleep(450);
      this.sim.privateState = this.adminState();
      // The operator's admit, made on your behalf: this device knows it is yours.
      await this.run('admit', h, () => this.sim.call('admit', M.handleBytes(h), id.publicKey, encodeProfile(p)));
      this.seats.set(h, { handle: h, sk: id.secretKey, pk: id.publicKey, ps: { ...emptyPrivateState(), secretKey: id.secretKey } });
      this.me = h;
      this.user = h;
      this.joined = true;
      await sleep(350);
    });
    if (gen !== this.gen) return;
    // The room notices you. Each of these is a real seal in the contract, made with another member's key.
    this.admirers(h).forEach((a, i) =>
      this.later(ADMIRER_DELAYS[i] ?? ADMIRER_DELAYS[ADMIRER_DELAYS.length - 1]! + (i - ADMIRER_DELAYS.length + 1) * 9000, async () => {
        await this.signalRaw(a, h);
        // Your client syncs, so if you had already sealed for them, it records the match now.
        const from = this.seats.get(a);
        const to = this.seats.get(h);
        if (from && to) await this.syncPair(to, from);
      }),
    );
  }

  /**
   * Who seals for a newcomer, in the order they do: about half the cast with a seal left, fixed for this tab.
   * Members open to hiring always, then a score per member from the tab's seed, which favours co-founders. One of the
   * first rows after @acme is always in, so a newcomer who seals near the top of the list can find a fit.
   */
  private admirers(newcomer: string): string[] {
    const idx = this.idx();
    const cast = ROOM_CAST.filter(
      (c) => c.handle !== newcomer && !HIDDEN.has(c.handle) && this.seats.has(c.handle) && this.keys.slotsLeft(idx, this.seats.get(c.handle)!) > 0,
    );
    const want = Math.round(cast.length * ADMIRER_SHARE);
    const score = (c: (typeof cast)[number]) =>
      unit(this.salt, c.handle) - (c.handle === FIRST_ADMIRER ? 3 : c.profile.openTo.includes('hire') ? 2 : c.profile.openTo.includes('cofound') ? 0.25 : 0);
    const ranked = [...cast].sort((a, b) => score(a) - score(b));
    const out = ranked.slice(0, want);
    // The first rows the eye lands on: at least one of them (besides @acme) seals for you.
    const top = cast.filter((c) => c.handle !== FIRST_ADMIRER).slice(0, 3);
    if (top.length && !top.some((c) => out.includes(c)) && out.length) {
      const swapIn = [...top].sort((a, b) => score(a) - score(b))[0]!;
      const swapOut = [...out].reverse().find((c) => !c.profile.openTo.includes('hire'));
      if (swapOut) out.splice(out.indexOf(swapOut), 1, swapIn);
    }
    // @acme first, then the rest in an order of their own, so the count rises as the list's rows do not.
    return out
      .map((c) => c.handle)
      .sort((a, b) => (a === FIRST_ADMIRER ? -1 : b === FIRST_ADMIRER ? 1 : unit(this.salt + 1, a) - unit(this.salt + 1, b)));
  }

  private later(ms: number, fn: () => Promise<void>) {
    const gen = this.gen;
    // Plain setTimeout, not window's: the engine also runs under Node in the tests.
    const id = setTimeout(() => {
      if (gen !== this.gen) return;
      if (!this.joined || this.busy) {
        this.later(900, fn);
        return;
      }
      void this.locked(async () => {
        if (gen !== this.gen) return;
        try {
          await fn();
          this.scheduleReplies();
        } catch {
          /* the room was reset */
        }
        this.emit();
      });
    }, ms);
    this.timers.push(id);
  }

  actAs(handle: string) {
    if (!this.seats.has(handle)) return;
    this.me = handle;
    this.emit();
  }

  async seal(target: string, onStage?: (s: SealStage) => void): Promise<{ mutualWith?: string }> {
    const me = this.mySeat();
    const them = this.seats.get(target);
    if (!them || HIDDEN.has(target)) throw new Error(`@${target} is not in the room.`);
    if (them === me) throw new Error('You can’t seal for yourself.');
    const idx = this.idx();
    if (this.keys.sealed(idx, me, them.pk)) throw new Error('You already sealed a half for them.');
    if (this.keys.slotsLeft(idx, me) === 0) throw new Error('All eight of your halves are sealed.');
    return this.busyWith(async () => {
      // The stage beats are paced so the steps can be read. On Preview each
      // stage is real work: proving locally, then submitting through Lace.
      onStage?.('prove');
      await sleep(650);
      const prepared = M.prepareSignal(me.ps, this.fast(), them.pk);
      onStage?.('submit');
      await this.act(me, prepared, 'signal');
      await sleep(350);
      onStage?.('filed');
      this.emit();
      await sleep(500);
      onStage?.('sync');
      // Every member's device syncs, but the new envelope sits only in the target's inbox, so only the
      // target's client and ours can have anything to do. If the target had sealed for us, they confirm the match.
      await this.syncPair(them, me);
      this.scheduleReplies();
      return this.keys.mutual(this.idx(), me, them.pk) ? { mutualWith: target } : {};
    });
  }

  async setProfile(profile: Profile): Promise<void> {
    const me = this.mySeat();
    const p = normProfile(profile);
    const problems = profileProblems(p);
    if (problems.length) throw new Error(problems.join(' '));
    const cells = encodeProfile(p);
    await this.busyWith(async () => {
      await sleep(300);
      await this.run('setProfile', me.handle, () => {
        this.sim.privateState = { ...me.ps, call: undefined };
        return this.sim.call('setProfile', cells);
      });
    });
  }

  private draftKey(target: string) {
    return `${this.me}\u0000${target}`;
  }

  draftNote(handle: string): Note | undefined {
    const n = this.drafts.get(this.draftKey(handle));
    return n ? { ...n } : undefined;
  }

  setDraftNote(handle: string, note: Note | undefined): void {
    const k = this.draftKey(handle);
    if (note) this.drafts.set(k, { text: note.text ?? '', contact: note.contact ?? '' });
    else this.drafts.delete(k);
  }

  draftFile(handle: string): Attachment | undefined {
    const f = this.draftFiles.get(this.draftKey(handle));
    return f ? { ...f } : undefined;
  }

  setDraftFile(handle: string, file: Attachment | undefined): void {
    const k = this.draftKey(handle);
    // Checked from its bytes: a renamed or oversized file throws a sentence here, before it is kept.
    if (file) this.draftFiles.set(k, toAttachment(file.name, file.bytes));
    else this.draftFiles.delete(k);
  }

  /**
   * Posts this seat's note for `handle`. A file (the draft's, unless `file` says otherwise) is sealed for the
   * pair and put on the file host first, and the note carries its ref. Nothing leaves before the match checks pass.
   */
  async leaveNote(handle: string, note?: Note, file?: Attachment | null): Promise<void> {
    const me = this.mySeat();
    const them = this.seats.get(handle);
    if (!them || them === me) throw new Error(`@${handle} is not in the room.`);
    const key = this.draftKey(handle);
    const n = note ?? this.drafts.get(key);
    const picked = file === undefined ? this.draftFiles.get(key) : (file ?? undefined);
    if (!n && !picked) throw new Error(`Write a note for @${handle} first.`);
    // The engine sets `file` itself, once the file is sealed: a ref passed in by the caller is ignored.
    const base: Note = { text: n?.text ?? '', contact: n?.contact ?? '' };
    const a = picked ? toAttachment(picked.name, picked.bytes) : undefined;
    const problems = noteProblems(a ? { ...base, file: pendingRef(a) } : base);
    if (problems.length) throw new Error(problems.join(' '));
    const idx = this.idx();
    if (!this.keys.mutual(idx, me, them.pk)) throw new Error(`You and @${handle} have not matched. Notes can only be sent after a match.`);
    if (this.keys.noteSent(idx, me, them.pk)) throw new Error(`You already sent your note to @${handle}. Each side sends one.`);
    await this.busyWith(async () => {
      await sleep(400);
      // Checked again inside the lock: a timer may have changed the ledger meanwhile.
      if (this.keys.noteSent(this.idx(), me, them.pk)) throw new Error(`You already sent your note to @${handle}. Each side sends one.`);
      let out: Note = base;
      if (a) {
        const { blob, file: ref } = await sealFile(me.sk, them.pk, a);
        if ((await this.files.put(blob)) !== ref.ref) throw new Error('The file host stored something else. Nothing was sent.');
        out = { ...base, file: ref };
      }
      await this.leaveNoteRaw(me, them, out);
    });
    this.drafts.delete(key);
    this.draftFiles.delete(key);
  }

  async notes(handle: string): Promise<{ mine?: Note; theirs?: Note }> {
    const me = this.joined ? this.seats.get(this.me) : undefined;
    const them = this.seats.get(handle);
    if (!me || !them || me === them || !this.sim) return {};
    return pairNotes(this.sim.ledger(), me.sk, them.pk);
  }

  async openAttachment(handle: string, whose: 'mine' | 'theirs'): Promise<Attachment> {
    const me = this.mySeat();
    const them = this.seats.get(handle);
    if (!them || them === me) throw new Error(`@${handle} is not in the room.`);
    const n = (await this.notes(handle))[whose];
    if (!n) throw new Error(whose === 'mine' ? `You haven’t sent your note to @${handle} yet.` : `@${handle} hasn’t sent a note yet.`);
    if (!n.file) throw new Error('This note has no file attached.');
    const blob = await this.files.get(n.file.ref);
    if (!blob) throw new Error('The sealed file is no longer on the file host.');
    return openFile(me.sk, them.pk, whose === 'mine' ? me.pk : them.pk, blob, n.file);
  }

  // -- stamps: the real circuit, through the simulator. No wallet, no fee.

  async stampStatus(handle: string, file: Attachment): Promise<StampStatus> {
    const me = this.mySeat();
    const them = this.seats.get(handle);
    if (!them || them === me) throw new Error(`@${handle} is not in the room.`);
    const d = await this.digest(file);
    const s = pairStamps(this.sim.ledger(), me.sk, them.pk, d);
    const mark = (author: Seat): StampMark => ({ ...this.stampBlocks.get(stampKeyHex(me.sk, them.pk, author.pk, d)) });
    return { digestHex: M.toHex(d), ...(s.mine ? { mine: mark(me) } : {}), ...(s.theirs ? { theirs: mark(them) } : {}) };
  }

  async stampFile(handle: string, file: Attachment, onStage?: (s: SealStage | string) => void): Promise<StampStatus> {
    const me = this.mySeat();
    const them = this.seats.get(handle);
    if (!them || them === me) throw new Error(`@${handle} is not in the room.`);
    const d = await this.digest(file);
    // The same checks the circuit makes, so a refusal reads as a sentence.
    const refuse = () => {
      const p = stampProblem(this.sim.ledger(), me.sk, them.pk, d);
      if (p === 'not-matched') throw new Error('Stamps are only for matches.');
      if (p === 'already-stamped') throw new Error('You already stamped this file.');
    };
    refuse();
    await this.busyWith(async () => {
      // Paced like a seal so the steps can be read. On Preview each one is real work.
      onStage?.('prove');
      await sleep(650);
      onStage?.('submit');
      // Checked again inside the lock: a cast member's client may have moved the ledger meanwhile.
      refuse();
      await this.stampRaw(me, them, d);
      await sleep(350);
      onStage?.('filed');
      this.emit();
      await sleep(400);
    });
    return this.stampStatus(handle, file);
  }

  async reset() {
    this.gen++;
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
    this.me = '';
    this.user = '';
    this.joined = false;
    this.emit();
    await this.locked(() => this.init());
  }

  /** For the explainer only: short hex of a byte string. */
  static short = short;
}
