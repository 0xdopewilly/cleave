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
import { Sim } from '../../../../src/test/sim';
import { KeyCache, fastLedger, snapshot, type Snap, type SnapPart } from './keycache';
import type { CircuitName, DirectoryRow, Engine, EngineView, FeedItem, PairInfo, Person, SealStage } from './types';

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
};

/** Members that exist for testing and stay out of the directory. */
const HIDDEN = new Set(['probe']);
/** Cast members who seal for a newcomer a few seconds after they join, if they are in the cast. Others with "Hiring" fill in. */
const ADMIRERS = ['acme', 'quietledger'];
const ADMIRER_DELAYS = [2600, 7800];
/** How long a cast member takes to post their note after a match with you. */
const REPLY_MS = 3200;

const short = (u: Uint8Array) => M.toHex(u).slice(0, 4) + '…' + M.toHex(u).slice(-4);
const shortHex = (x: string) => `${x.slice(0, 4)}…${x.slice(-4)}`;
const fp = (p: JubjubPoint) => p.x.toString(16).padStart(8, '0').slice(0, 4) + '·' + p.y.toString(16).slice(-4);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
  for (const [k, v] of b.notes)
    if (!a.notes.has(k)) {
      add('note index', k);
      add(`ciphertext (${v.length / 2} B)`, v);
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
  private timers: number[] = [];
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
  /** The public ledger as of the last transaction. Every change goes through run(), so it is the next call's "before". */
  private snap: Snap | null = null;
  private view: EngineView;
  /** How long the last init() took to build and seed the room, in ms. */
  initMs = 0;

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
    this.keys = new KeyCache();
    this.snap = null;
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
        await this.leaveNoteRaw(s, you, await this.castReply(s, you));
      });
    }
  }

  /**
   * The note a cast member's client posts after a match. A member whose public profile is open to hiring
   * attaches a one-page role brief, sealed with the pair key and parked on the file host, as any member's file would be.
   */
  private async castReply(from: Seat, to: Seat): Promise<Note> {
    const profile = this.keys.profileOrEmpty(this.idx(), from.pk);
    if (!profile.openTo.includes('hire')) return replyNote(from.handle);
    try {
      const a = toAttachment(`${from.handle}-role.pdf`, rolePdf(from.handle, profile));
      const { blob, file } = await sealFile(from.sk, to.pk, a);
      if ((await this.files.put(blob)) !== file.ref) throw new Error('The file host stored something else.');
      return { ...replyNote(from.handle, true), file };
    } catch (e) {
      console.warn(`[cleave] sandbox reply from @${from.handle} goes without its file:`, e);
      return replyNote(from.handle);
    }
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
   * exactly as on Preview. Then the room comes alive around you: a couple of members quietly seal for the
   * newcomer. You see the count rise and never who, which is the whole point.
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
      this.later(ADMIRER_DELAYS[i] ?? 9000, async () => {
        await this.signalRaw(a, h);
        // Your client syncs, so if you had already sealed for them, it records the match now.
        const from = this.seats.get(a);
        const to = this.seats.get(h);
        if (from && to) await this.syncPair(to, from);
      }),
    );
  }

  /** Who seals for a newcomer: the preferred handles if the cast has them, then members open to hiring, then anyone with a seal left. */
  private admirers(newcomer: string): string[] {
    const idx = this.idx();
    const cast = ROOM_CAST.filter((c) => c.handle !== newcomer && !HIDDEN.has(c.handle) && this.seats.has(c.handle));
    const order = [
      ...ADMIRERS.filter((h) => cast.some((c) => c.handle === h)),
      ...cast.filter((c) => c.profile.openTo.includes('hire')).map((c) => c.handle),
      ...cast.map((c) => c.handle),
    ];
    const out: string[] = [];
    for (const h of order) {
      if (out.includes(h) || this.keys.slotsLeft(idx, this.seats.get(h)!) === 0) continue;
      out.push(h);
      if (out.length === ADMIRER_DELAYS.length) break;
    }
    return out;
  }

  private later(ms: number, fn: () => Promise<void>) {
    const gen = this.gen;
    const id = window.setTimeout(() => {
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

  async reset() {
    this.gen++;
    this.timers.forEach((t) => window.clearTimeout(t));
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
