// Live engine: Cleave's open demo room on Midnight Preview, through the Lace
// DApp connector. Proofs come from the wallet's proving provider (Lace's
// configured proof server), fees and submission go through Lace, and the ledger
// is read straight from the Preview indexer. The circuits, witnesses and SDK
// are the same ones the Sandbox and the Node tests use.
//
// This module is the light half: reading and showing the room, the member key, drafts, conversations. Midnight.js
// and the wallet connector (live-wallet.ts, with the ~10 MB ledger WASM) load only once a wallet is found in this
// browser or Connect is pressed, so a phone watching the room never downloads them.
// SPDX-License-Identifier: Apache-2.0
import type { ConnectedAPI } from '@midnight-ntwrk/dapp-connector-api';
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { pureCircuits, type Ledger, type CleavePrivateState, type OutgoingSignal } from '../../../../contract/index';
import * as M from '../../../../src/cleave';
import { emptyProfile, encodeProfile, profileProblems, type Profile } from '../../../../src/profile';
import { noteIndex, noteLeft, noteProblems, pairNotes, sealNote, type Note } from '../../../../src/note';
import { httpFileHost, openFile, sealFile, toAttachment, type Attachment, type FileRef } from '../../../../src/file';
import { ROOM_CAST, roomAdminSecret } from '../../../../src/room-public';
import { CHAT_RELAYS, chatProblems, nostrTransport } from '../../../../src/chat';
import {
  blockTime,
  fileDigest,
  firstBlockWith,
  hasStampCircuit,
  isStampHex,
  pairStamps,
  prepareStamp,
  stampArgs,
  stampIndexOf,
  stampKeyHex,
  stampLiveOn,
  stampProblem,
} from '../../../../src/stamp';
import room from '../../../../deployments/preview-room.json';
import { PREVIEW, readLedgerAt, readLedgerAtHeight, type IndexerAction, type LastAction } from '../ledger';
import { KeyCache, fastLedger, snapshot, type Me, type Snap } from './keycache';
import { ChatBook, emptyThread, storedSeen } from './chatbook';
import { explain, explainRead } from './explain';
import { ReadOrder, oneAtATime } from './guards';
import { findWallet } from './wallet-detect';
import type { TxOutcome, WalletSession } from './live-wallet';
import type {
  ChatThread,
  CircuitName,
  DirectoryRow,
  Engine,
  EngineView,
  FeedItem,
  LiveStatus,
  PairInfo,
  Person,
  SealResult,
  SealStage,
  StampMark,
  StampStatus,
} from './types';

export const ROOM_ADDRESS: string = room.contract.address;
const INDEXER_WS = 'wss://indexer.preview.midnight.network/api/v4/graphql/ws';
const POLL_MS = 8_000;
/** Polls in a row that may fail before the view says it is not updating. */
const STALE_AFTER = 3;
/** How long a page that found no wallet keeps looking for Lace to inject. */
const WALLET_WATCH_MS = 30_000;
/** How long to wait for Lace's connect window before offering a retry. The request stays live, so a late approval still lands. */
const CONNECT_PATIENCE_MS = 25_000;
/** Lace's background worker falls asleep after ~30 s of silence, and then has to wake and re-sync before its window can draw. A light call every 20 s keeps it awake while this tab is open. */
const HEARTBEAT_MS = 20_000;
/** How long a transaction may take to show on the indexer before it is reported as still confirming and the queue moves on. */
const TX_WAIT_MS = 150_000;
/** A seal saved before it was sent and never seen on the ledger is dropped after this long (the transaction's TTL is 1 h). */
const PENDING_DROP_MS = 75 * 60_000;
/** Earlier moves shown when the Ledger page first loads, and how many recent actions each poll reads. */
const HISTORY_ACTIONS = 20;
const POLL_ACTIONS = 10;
const FEED_MAX = 40;
/** Members that exist for testing (the e2e script's self-admitted key) and stay out of the directory. */
const HIDDEN = new Set(['probe']);
/** Every circuit a member may call, in the order a new member is likely to need them. Their keys are fetched ahead. 'stamp' joins them only in a room that has it. */
const MEMBER_CIRCUITS: CircuitName[] = ['signal', 'respond', 'confirm', 'leaveNote', 'setProfile'];
const CIRCUITS = new Set<string>(['admit', 'signal', 'respond', 'confirm', 'leaveNote', 'setProfile', 'stamp']);

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

let walletModule: Promise<typeof import('./live-wallet')> | null = null;
/** The wallet half, downloaded once. A failed download is tried again on the next call. */
function loadWalletModule(): Promise<typeof import('./live-wallet')> {
  if (!walletModule) {
    walletModule = import('./live-wallet');
    walletModule.catch(() => {
      walletModule = null;
    });
  }
  return walletModule;
}

const STORE_KEY = `mutual:live:v1:${ROOM_ADDRESS}`;
/** When this browser last read each conversation: { [relay key prefix]: ms }. Times only, never a message. */
const CHAT_SEEN_KEY = `cleave-chat-seen:v1:${ROOM_ADDRESS}`;
/**
 * Where stamps this browser knows of landed: { [stamp key hex]: [block, ms] } (ms 0 when unknown). Public facts about
 * entries only the pair can find; kept so a stamp's date shows again without asking the indexer.
 */
const STAMP_BLOCKS_KEY = `cleave-stamp-blocks:v1:${ROOM_ADDRESS}`;

// ---- this browser's member identity ----------------------------------------

/** A seal on record. `pending`: saved (ms) before it was sent, and not seen on the ledger yet. */
type Out = OutgoingSignal & { pending?: number };
type SavedOut = { tx: string; ty: string; e: string; slot: number; pending?: number };
/** v1 layout. `drafts` (on-device notes, by target handle) and `pending` are optional, so older saves and backups still load. */
type Saved = { v: 1; sk: string; handle?: string; outgoing: SavedOut[]; drafts?: Record<string, Note> };
type Identity = { sk: bigint; handle?: string; outgoing: Out[]; drafts: Record<string, Note> };

/** Keeps only well-formed drafts from a save or a backup. */
function cleanDrafts(d: unknown): Record<string, Note> {
  const out: Record<string, Note> = {};
  if (!d || typeof d !== 'object') return out;
  for (const [h, n] of Object.entries(d as Record<string, unknown>)) {
    const x = n as Partial<Note> | null;
    if (x && typeof x.text === 'string' && typeof x.contact === 'string') out[h] = { text: x.text, contact: x.contact };
  }
  return out;
}

/** Fills in missing fields, so a partial profile from a form never crashes the encoder. */
function normProfile(p: Partial<Profile> | undefined): Profile {
  return { headline: p?.headline ?? '', about: p?.about ?? '', link: p?.link ?? '', openTo: [...(p?.openTo ?? [])] };
}

function loadSaved(): Saved | null {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Saved;
    if (s.v !== 1 || typeof s.sk !== 'string' || !Array.isArray(s.outgoing)) return null;
    BigInt(`0x${s.sk}`);
    return s;
  } catch {
    return null;
  }
}

function toSaved(id: Identity): Saved {
  return {
    v: 1,
    sk: id.sk.toString(16),
    handle: id.handle,
    outgoing: id.outgoing.map((o) => ({
      tx: o.target.x.toString(16),
      ty: o.target.y.toString(16),
      e: o.ephemeral.toString(16),
      slot: o.slot,
      ...(o.pending ? { pending: o.pending } : {}),
    })),
    ...(Object.keys(id.drafts).length ? { drafts: id.drafts } : {}),
  };
}

function fromSaved(s: Saved): Identity {
  return {
    sk: BigInt(`0x${s.sk}`),
    handle: s.handle,
    outgoing: s.outgoing.map((o) => ({
      target: { x: BigInt(`0x${o.tx}`), y: BigInt(`0x${o.ty}`) } as JubjubPoint,
      ephemeral: BigInt(`0x${o.e}`),
      slot: o.slot,
      ...(Number.isSafeInteger(o.pending) && (o.pending as number) > 0 ? { pending: o.pending } : {}),
    })),
    drafts: cleanDrafts(s.drafts),
  };
}

/**
 * Two lists of seals for the same key, as one: one entry per target. A landed record beats a pending one; two
 * records of the same kind keep `a`'s (with derived one-time keys they are the same anyway). Nothing is ever dropped
 * here, so a tab, a restore or a merge can only add seals.
 */
function mergeOutgoing(a: readonly Out[], b: readonly Out[]): Out[] {
  const out = new Map<string, Out>();
  for (const o of [...a, ...b]) {
    const k = M.pointKey(o.target);
    const had = out.get(k);
    if (!had || (had.pending && !o.pending)) out.set(k, o);
  }
  return [...out.values()];
}

const sameOutgoing = (a: readonly Out[], b: readonly Out[]) =>
  a.length === b.length && a.every((o, i) => o.ephemeral === b[i]!.ephemeral && M.samePoint(o.target, b[i]!.target) && o.pending === b[i]!.pending);

// ---- draft files ---------------------------------------------------------------
//
// A file attached to a draft note stays on this device: IndexedDB (a 2 MB file is too big for
// localStorage), keyed by room and target handle, mirrored in memory so reads are synchronous.
// Every call is guarded: with IndexedDB blocked (private window, storage off) drafts live in memory only.

const FILE_DB = 'cleave-files';
const FILE_STORE = 'drafts';
const fileKey = (handle: string) => `${ROOM_ADDRESS}:${handle}`;

let fileDb: Promise<IDBDatabase | null> | null = null;
function openFileDb(): Promise<IDBDatabase | null> {
  fileDb ??= new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(FILE_DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(FILE_STORE)) req.result.createObjectStore(FILE_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return fileDb;
}

/** Runs one request against the drafts store. Resolves undefined on any failure; never throws. */
async function fileStore<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  try {
    const db = await openFileDb();
    if (!db) return undefined;
    return await new Promise<T | undefined>((resolve) => {
      try {
        const req = fn(db.transaction(FILE_STORE, mode).objectStore(FILE_STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });
  } catch {
    return undefined;
  }
}

/** This room's saved draft files, by target handle. Anything malformed, renamed or oversized is skipped. */
async function loadDraftFiles(): Promise<Map<string, Attachment>> {
  const out = new Map<string, Attachment>();
  const prefix = fileKey('');
  const range = (() => {
    try {
      return IDBKeyRange.bound(prefix, `${prefix}￿`);
    } catch {
      return undefined;
    }
  })();
  if (!range) return out;
  const [keys, values] = await Promise.all([fileStore('readonly', (s) => s.getAllKeys(range)), fileStore('readonly', (s) => s.getAll(range))]);
  if (!keys || !values || keys.length !== values.length) return out;
  keys.forEach((k, i) => {
    const v = values[i] as Partial<Attachment> | null;
    if (typeof k !== 'string' || !v || typeof v.name !== 'string' || !(v.bytes instanceof Uint8Array)) return;
    try {
      out.set(k.slice(prefix.length), toAttachment(v.name, v.bytes));
    } catch {
      /* no longer allowed: leave it out */
    }
  });
  return out;
}

/** Deletes every draft file this room has in this browser (sign-out, or a different key restored). */
const clearDraftFiles = () =>
  fileStore('readwrite', (s) => s.delete(IDBKeyRange.bound(fileKey(''), `${fileKey('')}￿`)));

const saveDraftFile = (handle: string, a: Attachment) =>
  fileStore('readwrite', (s) => s.put({ name: a.name, kind: a.kind, bytes: a.bytes }, fileKey(handle)));
const dropDraftFile = (handle: string) => fileStore('readwrite', (s) => s.delete(fileKey(handle)));

/** A stand-in ref, so noteProblems() can check the text and contact of a note whose file isn't sealed yet. */
const pendingRef = (a: Attachment): FileRef => ({ ref: '0'.repeat(32), kind: a.kind, kb: Math.max(1, Math.ceil(a.bytes.length / 1024)) });

/** A failure already in plain words (a file step, a check before the transaction): shown as it is, never re-explained. */
class PlainError extends Error {}

/** A transaction that failed. `submitted`: it had reached the network, so the message never says "nothing was sent". */
class TxError extends Error {
  constructor(
    message: string,
    readonly submitted: boolean,
  ) {
    super(message);
  }
}

function fileStepError(e: unknown): PlainError {
  // fetch() rejects with a TypeError when the host can't be reached at all.
  if (e instanceof TypeError) return new PlainError('Could not reach the file host. Check your connection and try again. Nothing was sent.');
  // AbortSignal.timeout() in httpFileHost.
  if ((e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError')
    return new PlainError('The upload took too long. Check your connection and try again. Nothing was sent.');
  // The host's reply wasn't JSON (a proxy page, a dev server without /api/file).
  if (e instanceof SyntaxError) return new PlainError('The file host gave an answer this app can’t read. Nothing was sent.');
  const msg = e instanceof Error ? e.message : String(e);
  if (/\(429\)/.test(msg)) return new PlainError('Too many uploads from this network. Try again in a few minutes. Nothing was sent.');
  return new PlainError(/nothing was sent/i.test(msg) ? msg : `${msg.replace(/\.?$/, '.')} Nothing was sent.`);
}

const isTxFailed = (e: unknown) => {
  for (let c: unknown = e, i = 0; c && i < 6; c = (c as { cause?: unknown }).cause, i++) {
    const x = c as { name?: unknown; code?: unknown };
    if (x.name === 'TxFailedError' || x.code === 'MIDNIGHT_JS_C_TX_FAILED') return true;
  }
  return false;
};

// ---- stamp blocks ---------------------------------------------------------------

function loadStampBlocks(): Map<string, StampMark> {
  const out = new Map<string, StampMark>();
  try {
    const raw = localStorage.getItem(STAMP_BLOCKS_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    if (v && typeof v === 'object')
      for (const [k, e] of Object.entries(v as Record<string, unknown>)) {
        if (!/^[0-9a-f]{64}$/.test(k) || !Array.isArray(e) || !Number.isSafeInteger(e[0]) || e[0] <= 0) continue;
        out.set(k, { block: e[0] as number, ...(Number.isSafeInteger(e[1]) && (e[1] as number) > 0 ? { at: e[1] as number } : {}) });
      }
  } catch {
    /* storage blocked or the value is malformed: start empty */
  }
  return out;
}

function saveStampBlocks(m: Map<string, StampMark>) {
  try {
    const out: Record<string, number[]> = {};
    for (const [k, v] of m) if (v.block) out[k] = [v.block, v.at ?? 0];
    localStorage.setItem(STAMP_BLOCKS_KEY, JSON.stringify(out));
  } catch {
    /* storage blocked: the blocks are found again on request */
  }
}

/** Shown when the room's ledger can't be read: the indexer is down, or the room address points at an older contract. */
const READ_FAIL = 'Could not read the room on Preview. The indexer may be down, or the room is on an older contract. Sandbox works without it.';

export { explain };

// ---- the ledger as a feed ----------------------------------------------------

const shortHex = (x: string) => `${x.slice(0, 4)}…${x.slice(-4)}`;
/** One piece of a diff. `kind` says which circuit's row it belongs on (see BIT_HOME); `key` is the full hex, to tell our own. */
type Bit = { label: string; hex: string; kind: string; key?: string };

/** Which circuit's rows a piece of a diff belongs on, when one read holds several moves. */
const BIT_HOME: Record<string, CircuitName[]> = {
  envelope: ['signal'],
  nullifier: ['signal'],
  response: ['respond', 'signal'],
  'match id': ['confirm'],
  note: ['leaveNote'],
  stamp: ['stamp'],
  profile: ['setProfile', 'admit'],
};

// ---- the engine --------------------------------------------------------------

export class LiveEngine implements Engine {
  private listeners = new Set<() => void>();
  private sk: bigint;
  private handle: string | undefined;
  private outgoing: Out[];
  /** Note drafts by target handle. Saved with the key on this device; never sent until leaveNote(). */
  private drafts: Record<string, Note>;
  /** Draft files by target handle: IndexedDB mirrored here, so draftFile() is synchronous. Never sent until leaveNote(). */
  private draftFiles = new Map<string, Attachment>();
  /** Handles whose draft file changed before IndexedDB finished loading: the load must not overwrite them. */
  private touchedFiles = new Set<string>();
  /** Where sealed files are parked: this site's /api/file. It only ever sees padded ciphertext. */
  private host = httpFileHost(`${window.location.origin}/api/file`, fetch.bind(window));
  /** Files sealed and uploaded for a note or a message that hasn't landed yet: a retry reuses them instead of uploading a new blob. */
  private parked = new Map<string, { blob: Uint8Array; ref: FileRef; uploaded: boolean }>();
  /** Hashes and DH points the view reads on every render (it re-renders on every status change), computed once per key. */
  private keys = new KeyCache();
  private pkMemo: Me | null = null;
  private l: Ledger | null = null;
  /** The chain's tip, and the block the last state read is as of (its latest move). */
  private block = 0;
  private stateAt = 0;
  private prev: Snap | null = null;
  private feed: FeedItem[] = [];
  private feedId = 0;
  /** Transactions already in the feed, by hash. */
  private feedTx = new Set<string>();
  private own = new Set<string>();
  private ownRespond = false;
  private session: WalletSession | null = null;
  private stage: ((s: SealStage) => void) | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  /** The current transaction reached the network (Lace's submitTransaction answered). */
  private submitted = false;
  /** Transactions sent but not seen yet, each with the check that says it landed. */
  private awaiting: { label: string; since: number; landed: (s: Snap) => boolean }[] = [];
  private timer = 0;
  private api: ConnectedAPI | null = null;
  private beat = 0;
  private connectAttempt = 0;
  private connectTimer = 0;
  private walletWatch = 0;
  private status: LiveStatus;
  private view: EngineView;
  /** This key's conversations. Made when the first match needs one, dropped with the key. */
  private chat: ChatBook | null = null;
  /** The Sandbox is on screen: no polling, no relay sockets. */
  private paused = false;
  /** The tab is in the background: no polling until it is visible again. */
  private hidden = false;
  private started = false;
  /** Reads in the order they started, so a slow reply can't overwrite a newer one or add its rows twice. */
  private reads = new ReadOrder();
  private misses = 0;
  /** Another tab switched this browser's key while a transaction was in flight here: follow it once that ends. */
  private adoptLater = false;
  /** The room has the 'stamp' circuit: this build has it and the deployed contract has its verifier key. Re-read on every poll. */
  private stampOn = false;
  /** Where stamps landed, by stamp key hex: from our own transactions, the feed, or a search the person asked for. Persisted. */
  private stampBlocks = loadStampBlocks();
  /** Stamp keys (either author) of files this device has hashed for a pair: the feed records their block when they land. */
  private watched = new Set<string>();
  /** Both stamp keys for a pair and a digest, computed once per key. */
  private stampKeyMemo = new Map<string, { mine: string; theirs: string }>();
  /** SHA-256 of each file this device hashed, by its bytes, so a file is hashed once. */
  private digests = new WeakMap<Uint8Array, Promise<Uint8Array>>();
  /** The contract action the last read's state is as of (its block and time), when the indexer agreed on it. */
  private lastAction: LastAction | undefined;

  constructor() {
    const saved = loadSaved();
    const id: Identity = saved ? fromSaved(saved) : { sk: M.randomScalar(), handle: undefined, outgoing: [], drafts: {} };
    this.sk = id.sk;
    this.handle = id.handle;
    this.outgoing = id.outgoing;
    this.drafts = id.drafts;
    if (!saved) this.save();
    this.status = {
      wallet: findWallet() ? 'disconnected' : 'no-wallet',
      room: ROOM_ADDRESS,
      joined: false,
      handle: this.handle,
      pending: { respond: 0, confirm: 0 },
      txInFlight: false,
    };
    this.view = this.computeView();
    void loadDraftFiles().then((saved) => {
      if (!saved.size) return;
      for (const [h, a] of saved) if (!this.touchedFiles.has(h)) this.draftFiles.set(h, a);
      this.emit();
    });
    // A desktop browser with Lace: fetch the wallet half now, so Connect doesn't wait for it. A phone never does.
    if (findWallet()) void loadWalletModule().catch(() => {});
    // Lace injects window.midnight a moment after page load, and on a cold start that can take several seconds:
    // keep looking for a while, and again whenever the tab comes back into focus.
    if (this.status.wallet === 'no-wallet') {
      const until = Date.now() + WALLET_WATCH_MS;
      this.walletWatch = window.setInterval(() => {
        if (this.checkWallet() || Date.now() > until) window.clearInterval(this.walletWatch);
      }, 1000);
      window.addEventListener('focus', this.checkWallet);
    }
    window.addEventListener('storage', this.onStorage);
    window.addEventListener('beforeunload', this.onBeforeUnload);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.hidden = document.visibilityState === 'hidden';
  }

  async init(): Promise<void> {
    this.started = true;
    await this.refresh().catch((e) => {
      // A failed read is not a wallet problem, so it stays out of the Lace error log.
      console.warn('[cleave] could not read the room on Preview', e);
      this.missed();
      this.patch({ error: READ_FAIL });
    });
    this.schedule(false);
  }

  /** Live is off screen (the Sandbox is on): stop reading the ledger and close the relay sockets. */
  pause(): void {
    if (this.paused) return;
    this.paused = true;
    this.schedule(false);
    this.chat?.pause();
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.chat?.resume();
    this.schedule(true);
  }

  dispose() {
    window.clearInterval(this.timer);
    window.clearInterval(this.beat);
    window.clearTimeout(this.connectTimer);
    window.clearInterval(this.walletWatch);
    window.removeEventListener('focus', this.checkWallet);
    window.removeEventListener('storage', this.onStorage);
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.chat?.dispose();
    this.chat = null;
  }

  // -- polling

  /** Polls run while Live is on screen and the tab is visible. `readNow` reads at once (back from the Sandbox or the background). */
  private schedule(readNow: boolean) {
    window.clearInterval(this.timer);
    this.timer = 0;
    if (!this.started || this.paused || this.hidden) return;
    if (readNow) void this.poll();
    this.timer = window.setInterval(() => void this.poll(), POLL_MS);
  }

  private async poll() {
    await this.refresh().catch((e) => {
      console.warn('[cleave] could not read the room on Preview', e);
      this.missed();
    });
  }

  /** A read failed: after STALE_AFTER in a row, the view says the room isn't updating. */
  private missed() {
    this.misses++;
    if (this.misses >= STALE_AFTER && !this.status.stale) this.patch({ stale: true });
  }

  private onVisibility = () => {
    const hidden = document.visibilityState === 'hidden';
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    if (!hidden) this.checkWallet();
    this.schedule(!hidden);
  };

  /** No wallet yet: has Lace injected since? Returns true once there's nothing left to look for. */
  private checkWallet = (): boolean => {
    if (this.status.wallet !== 'no-wallet') return true;
    if (!findWallet()) return false;
    this.patch({ wallet: 'disconnected' });
    void loadWalletModule().catch(() => {});
    return true;
  };

  /** While a transaction is being proved or sent, closing the tab would lose it: ask first. */
  private onBeforeUnload = (ev: BeforeUnloadEvent) => {
    if (!this.status.txInFlight) return;
    ev.preventDefault();
    // Older browsers show the prompt only when returnValue is set.
    ev.returnValue = '';
  };

  // -- persistence

  /**
   * Saves the key, seals and drafts. Merges with what is stored first (union of seals by target), so two tabs, or a
   * tab and a restore, never overwrite each other's seals. If another tab has switched this browser to a different
   * key (restore, sign-out), its choice stands and nothing is written: this tab follows it (onStorage).
   * `replace` (restore, sign-out here) writes this tab's identity as it is.
   */
  private save(mode: 'merge' | 'replace' = 'merge') {
    try {
      if (mode === 'merge') {
        const stored = loadSaved();
        if (stored) {
          const s = fromSaved(stored);
          if (s.sk !== this.sk) return;
          this.outgoing = mergeOutgoing(this.outgoing, s.outgoing);
          this.handle ??= s.handle;
        }
      }
      localStorage.setItem(STORE_KEY, JSON.stringify(toSaved(this.identity())));
    } catch {
      /* storage blocked; this session still works and the key just won't survive a reload */
    }
  }

  private identity(): Identity {
    return { sk: this.sk, handle: this.handle, outgoing: this.outgoing, drafts: this.drafts };
  }

  /** Another tab changed the saved seat: take in its seals and drafts, or follow it to another key. */
  private onStorage = (ev: StorageEvent) => {
    if (ev.key !== null && ev.key !== STORE_KEY) return;
    const stored = loadSaved();
    // Removed: that tab is signing out, and writes its new key in a moment.
    if (!stored) return;
    const s = fromSaved(stored);
    if (s.sk === this.sk) {
      const merged = mergeOutgoing(this.outgoing, s.outgoing);
      const extra = !sameOutgoing(merged, s.outgoing);
      this.outgoing = merged;
      // Drafts are written as they are typed, so the stored ones are the newest.
      this.drafts = s.drafts;
      if (s.handle) this.handle = s.handle;
      // This tab knew seals that tab didn't: write the union back.
      if (extra) this.save();
      this.emit();
      return;
    }
    if (this.status.txInFlight) {
      this.adoptLater = true;
      return;
    }
    this.follow(s);
  };

  /** Switches to the key another tab saved, keeping draft files only if it is the same seat. */
  private follow(s: Identity) {
    this.useIdentity(s);
    this.draftFiles.clear();
    void loadDraftFiles().then((saved) => {
      for (const [h, a] of saved) if (!this.touchedFiles.has(h)) this.draftFiles.set(h, a);
      this.emit();
    });
    void this.refresh().catch(() => {});
  }

  /** Adds or replaces the record for one target, and saves at once. */
  private putOutgoing(o: Out) {
    this.outgoing = [...this.outgoing.filter((x) => !M.samePoint(x.target, o.target)), o];
    this.save();
  }

  /** Forgets a pending record for a seal that was never sent. A landed record is never dropped. */
  private dropPending(target: JubjubPoint) {
    const gone = (x: Out) => !!x.pending && M.samePoint(x.target, target);
    if (!this.outgoing.some(gone)) return;
    this.outgoing = this.outgoing.filter((x) => !gone(x));
    this.saveDropping(gone);
  }

  /** save() after dropping records: merged with what is stored, minus the dropped ones there too (a plain merge would bring them back). */
  private saveDropping(drop: (o: Out) => boolean) {
    try {
      const stored = loadSaved();
      if (stored) {
        const s = fromSaved(stored);
        if (s.sk !== this.sk) return;
        this.outgoing = mergeOutgoing(this.outgoing, s.outgoing.filter((o) => !drop(o)));
      }
      localStorage.setItem(STORE_KEY, JSON.stringify(toSaved(this.identity())));
    } catch {
      /* storage blocked */
    }
  }

  // Backups carry the key, signals and note drafts only. Draft files stay in this browser's IndexedDB.
  exportIdentity(): string {
    return JSON.stringify({ room: ROOM_ADDRESS, ...toSaved(this.identity()) }, null, 2);
  }

  /**
   * Restores a seat from a backup made by exportIdentity(). Resolves with whether that key is in the room. The same
   * key's seals are merged, never replaced, so an old backup can't drop a newer seal; seals missing from both are
   * rebuilt from the ledger on the next read (see M.recoverOutgoing).
   */
  async importIdentity(json: string): Promise<{ joined: boolean; handle?: string }> {
    const bad = 'That file isn’t a Cleave key backup.';
    let s: Saved & { room?: string };
    try {
      s = JSON.parse(json) as Saved & { room?: string };
    } catch {
      throw new Error(bad);
    }
    if (!s || s.v !== 1 || typeof s.sk !== 'string' || !Array.isArray(s.outgoing)) throw new Error(bad);
    if (s.room && s.room !== ROOM_ADDRESS) throw new Error('This backup is for a different room. Seats don’t carry over between rooms.');
    let id: Identity;
    try {
      id = fromSaved(s);
    } catch {
      throw new Error(bad);
    }
    if (this.status.txInFlight) throw new Error('Wait for the current transaction to finish.');
    if (id.sk === this.sk) {
      this.outgoing = mergeOutgoing(this.outgoing, id.outgoing);
      this.drafts = { ...id.drafts, ...this.drafts };
      this.handle ??= id.handle;
      this.save();
    } else {
      // Draft files belong to the seat that wrote them: a different key starts without them.
      this.draftFiles.clear();
      void clearDraftFiles();
      this.useIdentity(id);
      this.save('replace');
    }
    await this.refresh().catch(() => {});
    return { joined: this.status.joined, handle: this.status.handle ?? id.handle };
  }

  /** Stop using Lace in this tab. Lace still lists the site as allowed until it is removed in Lace's settings. */
  disconnect(): void {
    this.connectAttempt++;
    window.clearTimeout(this.connectTimer);
    this.dropWallet(undefined);
  }

  /**
   * Removes this browser's seat: the key, the seals it made, note drafts and draft files. The public
   * directory entry stays on chain; restoring the key backup brings the seat back. The caller should
   * have offered the backup first.
   */
  async signOut(): Promise<void> {
    if (this.status.txInFlight) throw new Error('Wait for the current transaction to finish, then sign out.');
    this.disconnect();
    try {
      localStorage.removeItem(STORE_KEY);
    } catch {
      /* storage blocked: nothing was saved */
    }
    this.draftFiles.clear();
    await clearDraftFiles();
    try {
      localStorage.removeItem(CHAT_SEEN_KEY);
      localStorage.removeItem(STAMP_BLOCKS_KEY);
    } catch {
      /* storage blocked: nothing was saved */
    }
    this.stampBlocks.clear();
    this.useIdentity({ sk: M.randomScalar(), handle: undefined, outgoing: [], drafts: {} });
    this.save('replace');
    await this.refresh().catch(() => {});
  }

  /** Switches the engine to another identity and forgets everything tied to the old one. */
  private useIdentity(id: Identity) {
    // Conversations belong to the key: close the relays and forget every thread before switching.
    this.chat?.dispose();
    this.chat = null;
    this.stampKeyMemo.clear();
    this.watched.clear();
    this.parked.clear();
    this.awaiting = [];
    this.sk = id.sk;
    this.handle = id.handle;
    this.outgoing = id.outgoing;
    this.drafts = id.drafts;
    this.touchedFiles.clear();
    this.pkMemo = null;
    this.keys = new KeyCache();
    this.own.clear();
    this.ownRespond = false;
    this.feed = this.feed.map((f) => ({ ...f, mine: false }));
    this.patch({ joined: false, handle: id.handle, pending: { respond: 0, confirm: 0 }, confirming: undefined });
  }

  /** This browser's key with its public point, recomputed only when the key changes (import). */
  private me(): Me {
    if (this.pkMemo?.sk !== this.sk) this.pkMemo = { sk: this.sk, pk: M.publicKey(this.sk) };
    return this.pkMemo;
  }

  private ps(): CleavePrivateState {
    return { secretKey: this.sk, outgoing: this.outgoing };
  }

  /** What M.recoverOutgoing and M.pendingActions read, answered from the snapshot and this key's caches. */
  private recoverOpts(s: Snap): M.RecoverOptions {
    const me = this.me();
    return {
      members: s.directory.map((d) => d.publicKey),
      sealed: (pk) => this.keys.sealed(s, me, pk),
      slotsUsed: M.SLOTS - this.keys.slotsLeft(s, me),
    };
  }

  // -- reading

  /** refresh() for a person's action: a failure is a sentence, never a bare "Failed to fetch". */
  private async read(): Promise<void> {
    try {
      await this.refresh();
    } catch (e) {
      console.warn('[cleave] could not read the room on Preview', e);
      throw new PlainError(explainRead(e));
    }
  }

  private async refresh(): Promise<void> {
    const ticket = this.reads.start();
    const r = await readLedgerAt(ROOM_ADDRESS, true, { actions: this.prev ? POLL_ACTIONS : HISTORY_ACTIONS });
    // A newer read already landed, or this answer came from an indexer node behind the last one: it is older news.
    if (!this.reads.accept(ticket, r.stateAt)) return;
    this.misses = 0;
    const { ledger: l, block, state, last } = r;
    // The room gains 'stamp' with a maintenance update at the same address, so this is re-read every time.
    const stampOn = hasStampCircuit() && stampLiveOn(state);
    if (stampOn && !this.stampOn && this.status.joined) void this.session?.warm(['stamp']);
    this.stampOn = stampOn;
    this.l = l;
    this.lastAction = last;
    this.block = block;
    if (r.stateAt !== undefined) this.stateAt = r.stateAt;
    const me = this.me();
    const next = snapshot(l);
    const entry = next.directory.find((d) => M.samePoint(d.publicKey, me.pk));
    if (entry && entry.handle !== this.handle) {
      this.handle = entry.handle;
      this.save();
    }
    const actions = r.actions ?? [];
    if (this.prev) {
      const rows = this.diff(this.prev, next, actions);
      if (rows.length) this.feed = [...rows, ...this.feed].slice(0, FEED_MAX);
    } else {
      this.seedFeed(actions);
    }
    for (const a of actions) this.feedTx.add(a.tx);
    this.prev = next;
    // Transactions sent earlier that have now landed (or never will).
    if (this.awaiting.length) this.awaiting = this.awaiting.filter((w) => !w.landed(next) && Date.now() - w.since < PENDING_DROP_MS);
    let todo: M.PendingAction[] = [];
    if (entry) {
      const opts = this.recoverOpts(next);
      const fl = fastLedger(l, next);
      this.reconcile(fl, opts);
      todo = M.pendingActions(fl, this.ps(), opts);
    }
    this.patch({
      joined: !!entry,
      handle: this.handle,
      pending: { respond: todo.filter((t) => t.kind === 'respond').length, confirm: todo.filter((t) => t.kind === 'confirm').length },
      lastRead: Date.now(),
      stale: false,
      confirming: this.awaiting.length ? this.awaiting.map((w) => ({ label: w.label, since: w.since })) : undefined,
      // A later read that works clears the first one's failure.
      ...(this.status.error === READ_FAIL ? { error: undefined } : {}),
    });
  }

  /**
   * Brings the seals on record in line with the ledger: a pending record whose pair nullifier landed becomes a plain
   * record; one that never landed is dropped after PENDING_DROP_MS (if it lands later, it is rebuilt below anyway);
   * and seals this key made that have no record at all (a closed tab, another tab, an old backup) are rebuilt from the
   * derived one-time key. Seals made with an older random key can't be rebuilt; pendingActions still answers for them.
   */
  private reconcile(fl: Ledger, opts: M.RecoverOptions) {
    const now = Date.now();
    let changed = false;
    const dropped = new Set<string>();
    const out: Out[] = [];
    for (const o of this.outgoing) {
      if (!o.pending) out.push(o);
      else if (opts.sealed!(o.target)) {
        out.push({ target: o.target, ephemeral: o.ephemeral, slot: o.slot });
        changed = true;
      } else if (now - o.pending > PENDING_DROP_MS) dropped.add(M.pointKey(o.target));
      else out.push(o);
    }
    const { recovered } = M.recoverOutgoing(fl, { secretKey: this.sk, outgoing: out }, opts);
    if (recovered.length) {
      out.push(...recovered);
      changed = true;
    }
    if (!changed && !dropped.size) return;
    this.outgoing = out;
    if (dropped.size) this.saveDropping((o) => !!o.pending && dropped.has(M.pointKey(o.target)));
    else this.save();
  }

  /** The first read: the room's latest moves from the indexer, so a quiet room's Ledger page isn't empty. Marked as history. */
  private seedFeed(actions: readonly IndexerAction[]) {
    const rows: FeedItem[] = [];
    for (const a of actions) {
      if (a.kind !== 'call' || !a.entryPoint || !CIRCUITS.has(a.entryPoint)) continue;
      rows.push({
        id: ++this.feedId,
        block: a.block,
        circuit: a.entryPoint as CircuitName,
        bits: [{ label: 'tx', hex: shortHex(a.tx) }],
        mine: false,
        history: true,
        tx: a.tx,
        ...(a.at ? { at: a.at } : {}),
      });
    }
    this.feed = [...this.feed, ...rows].slice(0, FEED_MAX);
  }

  /**
   * What changed between two reads, as feed rows. One row per transaction the indexer lists as new since the last
   * read, with its own block and hash; when a read holds several, each piece of the change goes to the row of the
   * circuit that writes it. Without a list (an older indexer answer), one row at the block the state is as of.
   */
  private diff(a: Snap, b: Snap, actions: readonly IndexerAction[]): FeedItem[] {
    const bits: Bit[] = [];
    const add = (label: string, kind: string, x: { has(k: string): boolean }, y: Iterable<string>) => {
      for (const v of y) if (!x.has(v)) bits.push({ label, hex: shortHex(v), kind, key: v });
    };
    add('envelope', 'envelope', a.inbox, b.inbox.keys());
    add('nullifier', 'nullifier', a.spent, b.spent);
    add('response', 'response', a.responses, b.responses);
    add('match id', 'match id', a.matches, b.matches);
    // Notes and stamps share the notes map: a stamp's value is the fixed marker, never a note's ciphertext.
    let newNotes = 0;
    const newStamps: string[] = [];
    for (const [k, v] of b.notes)
      if (!a.notes.has(k)) {
        if (isStampHex(v)) {
          newStamps.push(k);
          bits.push({ label: 'stamp index', hex: shortHex(k), kind: 'stamp', key: k }, { label: 'stamp marker (fixed)', hex: shortHex(v), kind: 'stamp' });
        } else {
          newNotes++;
          bits.push({ label: 'note index', hex: shortHex(k), kind: 'note', key: k }, { label: `ciphertext (${v.length / 2} B)`, hex: shortHex(v), kind: 'note' });
        }
      }
    let profileChanged = false;
    let myProfileChanged = false;
    const myKey = this.keys.profileKey(this.me().pk);
    for (const [k, v] of b.profiles)
      if (a.profiles.get(k) !== v) {
        profileChanged = true;
        if (k === myKey) myProfileChanged = true;
        bits.push({ label: 'profile key', hex: shortHex(k), kind: 'profile' }, { label: 'profile (public)', hex: shortHex(v), kind: 'profile' });
      }
    const grew = b.members > a.members;
    // A stamp of a file this device has hashed, dated from the feed without asking anyone: only when it is the one
    // thing that changed since the last read, so the contract's latest action (read with this state) is its own call.
    // Otherwise its block stays unknown, and the line offers to ask the indexer.
    const only = newStamps.length === 1 && bits.length === 2 && !grew ? newStamps[0]! : undefined;
    const last = this.lastAction;
    if (only && last?.call && this.watched.has(only) && !this.stampBlocks.get(only)?.block) this.setStampMark(only, { block: last.block, at: last.at }, false);
    // New transactions, oldest first, as rows.
    const fresh = actions.filter((x) => x.kind === 'call' && x.entryPoint && CIRCUITS.has(x.entryPoint) && !this.feedTx.has(x.tx)).reverse();
    if (!bits.length && !grew && !fresh.length) return [];
    const guess: CircuitName =
      b.matches.size > a.matches.size
        ? 'confirm'
        : b.inbox.size > a.inbox.size
          ? 'signal'
          : grew
            ? 'admit'
            : newNotes > 0
              ? 'leaveNote'
              : newStamps.length > 0
                ? 'stamp'
                : profileChanged
                  ? 'setProfile'
                  : 'respond';
    const rows: { circuit: CircuitName; block: number; tx?: string; at?: number; bits: Bit[] }[] = fresh.length
      ? fresh.map((x) => ({ circuit: x.entryPoint as CircuitName, block: x.block, tx: x.tx, ...(x.at ? { at: x.at } : {}), bits: [] }))
      : [{ circuit: guess, block: this.stateAt || this.block, bits: [] }];
    if (rows.length === 1) rows[0]!.bits = bits;
    else {
      // Several moves in one read: envelopes one per seal, every other piece to the first row whose circuit writes it.
      const signals = rows.filter((r) => r.circuit === 'signal');
      let nextSignal = 0;
      for (const bit of bits) {
        if (bit.kind === 'envelope' && signals.length) {
          signals[nextSignal++ % signals.length]!.bits.push(bit);
          continue;
        }
        const homes = BIT_HOME[bit.kind] ?? [];
        const row = homes.map((c) => rows.find((r) => r.circuit === c)).find(Boolean) ?? rows[rows.length - 1]!;
        row.bits.push(bit);
      }
    }
    return rows.reverse().map((r) => {
      let mine = r.bits.some((bit) => bit.key !== undefined && this.own.has(bit.key));
      // Only this key can rewrite its own profile, so a change there is ours.
      if (r.circuit === 'setProfile' && myProfileChanged) mine = true;
      if (r.circuit === 'respond' && this.ownRespond) {
        mine = true;
        this.ownRespond = false;
      }
      if (r.circuit === 'admit' && this.own.has('admit')) {
        mine = true;
        this.own.delete('admit');
      }
      return {
        id: ++this.feedId,
        block: r.block,
        circuit: r.circuit,
        bits: r.bits.map(({ label, hex }) => ({ label, hex })),
        mine,
        ...(r.tx ? { tx: r.tx } : {}),
        ...(r.at ? { at: r.at } : {}),
      };
    });
  }

  /** A member as the UI shows them. The profile is read from the chain; the deployment file and the cast are only a fallback for keys without one. */
  private person(l: Snap, handle: string, pk: JubjubPoint): Person {
    const saved = (room.members as unknown as { handle: string; role?: string; org?: string; profile?: Profile }[]).find((x) => x.handle === handle);
    const profile = this.keys.profile(l, pk) ?? saved?.profile ?? ROOM_CAST.find((x) => x.handle === handle)?.profile ?? emptyProfile();
    return { handle, role: profile.headline || saved?.role || '', org: saved?.org ?? '', profile };
  }

  private computeView(): EngineView {
    // The view reads the last ledger snapshot (plain JS sets), never the WASM-backed ledger: it re-renders on every status change.
    const l = this.prev;
    const live = { ...this.status };
    if (!l) {
      return {
        ready: false,
        mode: 'live',
        joined: this.status.joined,
        me: this.handle ?? 'you',
        seats: [],
        directory: [],
        sealedForMe: 0,
        slotsLeft: M.SLOTS,
        matches: [],
        pairs: [],
        stats: { members: 0, signals: 0, matches: 0 },
        feed: [],
        block: this.block,
        busy: this.status.txInFlight,
        live,
      };
    }
    const me = this.me();
    const myPk = me.pk;
    const keys = new Map<string, JubjubPoint>();
    const directory: DirectoryRow[] = [];
    for (const d of l.directory) {
      const isYou = M.samePoint(d.publicKey, myPk);
      if (HIDDEN.has(d.handle) && !isYou) continue;
      keys.set(d.handle, d.publicKey);
      directory.push({
        ...this.person(l, d.handle, d.publicKey),
        fp: `${d.publicKey.x.toString(16).padStart(8, '0').slice(0, 4)}·${d.publicKey.y.toString(16).slice(-4)}`,
        isYou,
        youSealed: !isYou && this.keys.sealed(l, me, d.publicKey),
        mutual: !isYou && this.keys.mutual(l, me, d.publicKey),
      });
    }
    const joined = live.joined;
    const matches = directory.filter((d) => d.mutual).map((d) => d.handle);
    const pairs: PairInfo[] = matches.map((h) => {
      const pk = keys.get(h)!;
      return { handle: h, mineSent: this.keys.noteSent(l, me, pk), theirsIn: this.keys.noteIn(l, me, pk) };
    });
    // Conversations follow the matches: the relays are first opened when there is one. Same pairs: nothing happens.
    if (joined && (matches.length || this.chat)) {
      if (!this.chat) {
        this.chat = new ChatBook({
          sk: this.sk,
          transport: () => nostrTransport(CHAT_RELAYS),
          ownsTransport: true,
          seen: storedSeen(CHAT_SEEN_KEY),
          onChange: () => this.emit(),
        });
        if (this.paused) this.chat.pause();
      }
      this.chat.setPairs(new Map(matches.map((h) => [h, keys.get(h)!])));
    }
    const chatNet = joined ? this.chat?.net() : undefined;
    return {
      ready: true,
      mode: 'live',
      joined,
      me: this.handle ?? 'you',
      seats: this.handle ? [this.person(l, this.handle, myPk)] : [],
      directory,
      sealedForMe: joined ? this.keys.admirers(l, me) : 0,
      slotsLeft: this.keys.slotsLeft(l, me),
      matches,
      pairs,
      ...(joined ? { myProfile: this.keys.profile(l, myPk) ?? emptyProfile(), chats: this.chat?.summaries() ?? [] } : {}),
      ...(chatNet ? { chatNet } : {}),
      stats: { members: l.members, signals: l.signals, matches: l.matchCount },
      feed: this.feed.map((f) => ({ ...f })),
      block: this.block,
      busy: this.status.txInFlight,
      live,
      stampLive: this.stampOn,
    };
  }

  private patch(p: Partial<LiveStatus>) {
    this.status = { ...this.status, ...p };
    this.emit();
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

  actAs(): void {
    /* Live holds exactly one key: this browser's. */
  }

  async reset(): Promise<void> {
    await this.read();
  }

  // -- the wallet

  /** Call it straight from a click: the Lace popup needs the user gesture, so nothing is awaited before connect(). */
  connect(): Promise<void> {
    const w = findWallet();
    if (!w) {
      this.patch({ wallet: 'no-wallet', error: 'Lace with a Midnight wallet was not found in this browser. Install Lace (Chrome or Edge) and enable Midnight.' });
      return Promise.resolve();
    }
    this.patch({ wallet: 'connecting', error: undefined });
    const attempt = ++this.connectAttempt;
    let pending: Promise<ConnectedAPI>;
    try {
      pending = w.connect('preview');
    } catch (e) {
      this.patch({ wallet: 'error', error: explain(e, { phase: 'connect' }) });
      return Promise.resolve();
    }
    // The wallet half downloads while Lace's window is open (already fetched on a desktop with Lace).
    void loadWalletModule().catch(() => {});
    // If Lace's window hangs on its loading screen (its worker was asleep), let the person try again
    // instead of leaving the button stuck. The first request stays open: approving it later still connects.
    window.clearTimeout(this.connectTimer);
    this.connectTimer = window.setTimeout(() => {
      if (attempt === this.connectAttempt && this.status.wallet === 'connecting') {
        this.patch({
          wallet: 'error',
          error: 'Lace hasn’t answered yet. If its window is stuck loading, close it and press Connect Lace again. Lace is usually ready on the second try.',
        });
      }
    }, CONNECT_PATIENCE_MS);
    return pending
      .then((api) => {
        window.clearTimeout(this.connectTimer);
        if (this.status.wallet === 'connected') return;
        return this.onConnected(api);
      })
      .catch((e) => {
        if (attempt !== this.connectAttempt || this.status.wallet === 'connected') return;
        window.clearTimeout(this.connectTimer);
        this.api = null;
        this.session = null;
        this.patch({ wallet: 'error', error: e instanceof PlainError ? e.message : explain(e, { phase: 'connect' }) });
      });
  }

  /** Forget a connection Lace has dropped, so the next click connects afresh. */
  private dropWallet(error: string | undefined) {
    window.clearInterval(this.beat);
    this.api = null;
    this.session = null;
    this.patch({ wallet: 'disconnected', error, address: undefined });
  }

  private async heartbeat() {
    if (!this.api || this.status.txInFlight) return;
    const s = await withTimeout(this.api.getConnectionStatus(), 10_000).catch(() => null);
    if (s?.status === 'disconnected') this.dropWallet('Lace disconnected. Connect again to carry on.');
  }

  /** Reports each step of a transaction (and when it started) for the status line. */
  private setStage(txStage: string) {
    this.patch({ txStage, txSince: Date.now() });
  }

  private async onConnected(api: ConnectedAPI) {
    this.api = api;
    let W: typeof import('./live-wallet');
    try {
      W = await loadWalletModule();
    } catch {
      throw new PlainError('Couldn’t download the wallet code from this site. Check your connection and press Connect Lace again.');
    }
    this.session = await W.openSession(api, {
      origin: window.location.origin,
      zkTag: __ZK_TAG__,
      indexer: PREVIEW.indexer,
      indexerWs: INDEXER_WS,
      contractAddress: ROOM_ADDRESS,
      hooks: {
        onProve: () => {
          this.stage?.('prove');
          this.setStage('Making your proof on this computer');
        },
        onProved: () => {
          this.stage?.('submit');
          this.setStage('Approve in Lace. Its window opens by itself');
        },
        onApprove: () => this.setStage('Approve in Lace. Its window opens by itself'),
        onSending: () => this.setStage('Sending to Midnight'),
        onSubmitted: () => {
          if (this.submitted) return;
          this.submitted = true;
          this.setStage('Waiting for the next block');
        },
      },
    });
    let address: string | undefined;
    try {
      address = (await api.getUnshieldedAddress()).unshieldedAddress;
    } catch {
      address = undefined;
    }
    this.patch({ wallet: 'connected', address, error: undefined });
    window.clearInterval(this.beat);
    this.beat = window.setInterval(() => void this.heartbeat(), HEARTBEAT_MS);
    // Fetch the keys the next transactions need now, while the person is still typing. 'stamp' only in a room that has it.
    const member: CircuitName[] = this.stampOn ? [...MEMBER_CIRCUITS, 'stamp'] : MEMBER_CIRCUITS;
    void this.session.warm(this.status.joined ? member : ['admit', ...member]);
  }

  // -- transactions

  /** One transaction at a time: Lace approves them in order, and the proof server queue stays small. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private requireWallet() {
    if (!this.session || this.status.wallet !== 'connected') throw new Error('Connect Lace first.');
  }

  /**
   * One transaction through Lace. `ps` may be a function: it runs inside the in-flight status after the wallet check,
   * so a seal reads the ledger and saves its record there. `prepare`, if given, returns the call's arguments (leaveNote
   * seals and uploads a file there). Failures in either are PlainErrors and reach the person as they are; nothing is
   * sent when they fail. `landed` says, from a snapshot, that the transaction is on the ledger: used when the wait for
   * the block runs out and the call returns `pending`. `onUnsent` runs when nothing reached the ledger.
   */
  private async call(
    circuit: CircuitName,
    id: string,
    ps: CleavePrivateState | (() => Promise<CleavePrivateState>),
    args: unknown[],
    label: string,
    o: { prepare?: () => Promise<unknown[]>; landed?: (s: Snap) => boolean; onUnsent?: () => void } = {},
  ): Promise<TxOutcome> {
    const session = this.session;
    if (!session || this.status.wallet !== 'connected') {
      o.onUnsent?.();
      throw new Error('Connect Lace first.');
    }
    this.submitted = false;
    this.patch({ txInFlight: true, txLabel: label, txStage: 'Checking Lace is awake', txSince: Date.now(), error: undefined });
    try {
      // A quick check first: it wakes Lace's worker now rather than at the approval, and catches a dropped connection.
      const s = this.api ? await withTimeout(this.api.getConnectionStatus(), 8_000).catch(() => null) : null;
      if (s?.status === 'disconnected') {
        this.dropWallet('Lace disconnected. Connect again, then retry.');
        throw new PlainError('Lace disconnected. Connect again, then retry.');
      }
      const state = typeof ps === 'function' ? await ps() : ps;
      if (o.prepare) args = await o.prepare();
      this.setStage('Building the transaction');
      const res = await session.submit(circuit, id, state, args, TX_WAIT_MS);
      if (res.pending && o.landed) {
        this.awaiting.push({ label, since: Date.now(), landed: o.landed });
        this.patch({ confirming: this.awaiting.map((w) => ({ label: w.label, since: w.since })) });
      }
      return res;
    } catch (e) {
      const sent = this.submitted;
      if (!sent || isTxFailed(e)) o.onUnsent?.();
      const msg = e instanceof PlainError ? e.message : explain(e, { circuit, submitted: sent });
      this.patch({ error: msg });
      throw new TxError(msg, sent);
    } finally {
      this.submitted = false;
      this.patch({ txInFlight: false, txLabel: undefined, txStage: undefined, txSince: undefined });
      if (this.adoptLater) {
        this.adoptLater = false;
        const stored = loadSaved();
        if (stored && fromSaved(stored).sk !== this.sk) this.follow(fromSaved(stored));
      }
    }
  }

  async join(handle: string, profile: Profile): Promise<void> {
    const h = handle.trim().replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9._-]{2,24}$/.test(h)) throw new Error('Use 2–24 letters, digits, dots, dashes or underscores.');
    const p = normProfile(profile);
    const problems = profileProblems(p);
    if (problems.length) throw new Error(problems.join(' '));
    const cells = encodeProfile(p);
    this.requireWallet();
    await this.read();
    if (this.status.joined) return;
    if (this.l?.directory.member(M.handleBytes(h)) || HIDDEN.has(h)) throw new Error('That handle is taken. Pick another.');
    const adminSecret = await roomAdminSecret();
    const myPk = this.me().pk;
    this.own.add('admit');
    const res = await this.serial(() =>
      this.call('admit', 'room-admin', { adminSecret, outgoing: [] }, [M.handleBytes(h), myPk, cells], `Joining as @${h}`, {
        landed: (s) => s.directory.some((d) => M.samePoint(d.publicKey, myPk)),
        onUnsent: () => this.own.delete('admit'),
      }),
    );
    this.handle = h;
    this.save();
    // The join is on its way or landed: a re-read that fails now is not a failed join.
    if (!res.pending) await this.refresh().catch(() => {});
  }

  /** Rewrites this key's public profile: one transaction. The contract derives the slot from the secret key, so it can only ever be ours. */
  async setProfile(profile: Profile): Promise<void> {
    if (!this.status.joined) throw new Error('Join the room first.');
    const p = normProfile(profile);
    const problems = profileProblems(p);
    if (problems.length) throw new Error(problems.join(' '));
    const cells = encodeProfile(p);
    const want = cells.map(M.toHex).join('');
    const myKey = this.keys.profileKey(this.me().pk);
    await this.serial(() => this.call('setProfile', 'member', this.ps(), [cells], 'Updating your profile', { landed: (s) => s.profiles.get(myKey) === want }));
    await this.refresh().catch(() => {});
  }

  draftNote(handle: string): Note | undefined {
    const n = this.drafts[handle];
    return n ? { ...n } : undefined;
  }

  setDraftNote(handle: string, note: Note | undefined): void {
    const next = { ...this.drafts };
    if (note) next[handle] = { text: note.text ?? '', contact: note.contact ?? '' };
    else delete next[handle];
    this.drafts = next;
    this.save();
  }

  draftFile(handle: string): Attachment | undefined {
    const f = this.draftFiles.get(handle);
    return f ? { ...f } : undefined;
  }

  setDraftFile(handle: string, file: Attachment | undefined): void {
    // Checked from its bytes: a renamed or oversized file throws a sentence here, before it is kept.
    const a = file ? toAttachment(file.name, file.bytes) : undefined;
    this.touchedFiles.add(handle);
    if (a) {
      this.draftFiles.set(handle, a);
      void saveDraftFile(handle, a);
    } else {
      this.draftFiles.delete(handle);
      void dropDraftFile(handle);
    }
  }

  /**
   * Seals `a` for the pair with `them` and parks it on the file host, once: a retry after a failed transaction or
   * publish reuses the same blob and ref (and skips the upload once it worked), instead of leaving a new blob behind
   * each time. Forget the entry (unpark) once the note or message carrying it has landed.
   */
  private async park(kind: 'note' | 'chat', handle: string, them: JubjubPoint, a: Attachment, onStage: (s: string) => void): Promise<{ key: string; ref: FileRef }> {
    const key = `${kind}|${handle}|${M.pointKey(them)}|${M.toHex(await this.digest(a))}`;
    let p = this.parked.get(key);
    if (!p) {
      onStage('Sealing your file');
      const { blob, file } = await sealFile(this.sk, them, a);
      p = { blob, ref: file, uploaded: false };
      this.parked.set(key, p);
    }
    if (!p.uploaded) {
      onStage('Uploading the sealed file');
      if ((await this.host.put(p.blob)) !== p.ref.ref) throw new Error('The file host stored something else.');
      p.uploaded = true;
    }
    return { key, ref: p.ref };
  }

  /**
   * After a match: encrypts this key's note for the pair and posts it (one transaction). Uses the saved draft when `note` is omitted.
   * A file (the draft's, unless `file` says otherwise) is sealed on this device and uploaded inside the same in-flight
   * status, after the match checks and before Lace is asked to approve. If anything fails, nothing is sent and the drafts stay.
   */
  async leaveNote(handle: string, note?: Note, file?: Attachment | null): Promise<void> {
    if (!this.status.joined) throw new Error('Join the room first.');
    const n = note ?? this.drafts[handle];
    const picked = file === undefined ? this.draftFiles.get(handle) : (file ?? undefined);
    if (!n && !picked) throw new Error(`Write a note for @${handle} first.`);
    // The engine sets `file` itself, once the file is sealed and stored: a ref passed in by the caller is ignored.
    const base: Note = { text: n?.text ?? '', contact: n?.contact ?? '' };
    const a = picked ? toAttachment(picked.name, picked.bytes) : undefined;
    const problems = noteProblems(a ? { ...base, file: pendingRef(a) } : base);
    if (problems.length) throw new Error(problems.join(' '));
    this.requireWallet();
    await this.read();
    const l = this.l!;
    const entry = M.directory(l).find((d) => d.handle === handle);
    if (!entry) throw new Error(`@${handle} is not in the room.`);
    if (!M.isMutual(l, this.sk, entry.publicKey)) throw new Error(`You and @${handle} have not matched. Notes can only be sent after a match.`);
    if (noteLeft(l, this.sk, entry.publicKey)) throw new Error(`You already sent your note to @${handle}. Each side sends one.`);
    const them = entry.publicKey;
    let parkedKey: string | undefined;
    // The match is on chain, so the file may leave this device now: sealed for the pair, then parked on the host.
    const prepare = async (): Promise<unknown[]> => {
      let out: Note = base;
      if (a) {
        try {
          const p = await this.park('note', handle, them, a, (s) => this.setStage(s));
          parkedKey = p.key;
          out = { ...base, file: p.ref };
        } catch (e) {
          throw fileStepError(e);
        }
      }
      return [await sealNote(this.sk, them, out)];
    };
    const idx = M.toHex(noteIndex(this.sk, them, M.publicKey(this.sk)));
    // Marked before sending, so the feed shows it as ours even if a poll reads the block first.
    this.own.add(idx);
    const res = await this.serial(() =>
      this.call('leaveNote', 'member', M.prepareNote(this.ps(), them), [], `Sending your note to @${handle}`, {
        prepare,
        landed: (s) => s.notes.has(idx),
        onUnsent: () => this.own.delete(idx),
      }),
    );
    if (parkedKey) this.parked.delete(parkedKey);
    // Still confirming: keep the drafts until it shows, in case it never does.
    if (!res.pending) {
      this.setDraftNote(handle, undefined);
      this.setDraftFile(handle, undefined);
    }
    await this.refresh().catch(() => {});
  }

  /** After a match: fetches the sealed file a note points at and opens it on this device. The ref in the note is checked before decrypting. */
  async openAttachment(handle: string, whose: 'mine' | 'theirs'): Promise<Attachment> {
    const l = this.l;
    if (!l) throw new Error('The room hasn’t loaded yet. Try again in a moment.');
    const entry = M.directory(l).find((d) => d.handle === handle);
    const me = M.publicKey(this.sk);
    if (!entry || M.samePoint(entry.publicKey, me)) throw new Error(`@${handle} is not in the room.`);
    const n = (await pairNotes(l, this.sk, entry.publicKey))[whose];
    if (!n) throw new Error(whose === 'mine' ? `You haven’t sent your note to @${handle} yet.` : `@${handle} hasn’t sent a note yet.`);
    if (!n.file) throw new Error('This note has no file attached.');
    let blob: Uint8Array | undefined;
    try {
      blob = await this.host.get(n.file.ref);
    } catch (e) {
      throw new Error(e instanceof TypeError ? 'Could not reach the file host. Check your connection and try again.' : (e as Error).message);
    }
    if (!blob) throw new Error('The file is no longer on the file host. Sealed files are kept for 90 days.');
    return openFile(this.sk, entry.publicKey, whose === 'mine' ? me : entry.publicKey, blob, n.file);
  }

  /** Both notes for the pair, decrypted on this device from the last ledger read. */
  async notes(handle: string): Promise<{ mine?: Note; theirs?: Note }> {
    const l = this.l;
    if (!l) return {};
    const entry = M.directory(l).find((d) => d.handle === handle);
    if (!entry || M.samePoint(entry.publicKey, M.publicKey(this.sk))) return {};
    return pairNotes(l, this.sk, entry.publicKey);
  }

  /**
   * Seals a half for `target`: one transaction. The record of the seal (with its one-time key, derived from the member
   * key: see M.derivedEphemeral) is saved, marked pending, before anything is sent, so a tab closed mid-flight loses
   * nothing. Once the seal is on chain, the answers and a match confirm follow (sync); if those fail, the seal still
   * counts: the result says `sealed` with a `followUp` sentence instead of throwing.
   */
  async seal(target: string, onStage?: (s: SealStage) => void): Promise<SealResult> {
    if (!this.status.joined) throw new Error('Join the room first.');
    // Before any stage is shown: a seal can't start without the wallet.
    this.requireWallet();
    await this.read();
    const entry = this.prev!.directory.find((d) => d.handle === target);
    if (!entry || (HIDDEN.has(target) && !M.samePoint(entry.publicKey, this.me().pk))) throw new Error(`@${target} is not in the room.`);
    if (M.samePoint(entry.publicKey, this.me().pk)) throw new Error('You can’t seal for yourself.');
    if (this.keys.sealed(this.prev!, this.me(), entry.publicKey)) throw new Error('You already sealed a half for them.');
    if (this.keys.slotsLeft(this.prev!, this.me()) === 0) throw new Error('All eight of your halves are sealed.');
    const pk = entry.publicKey;
    const nPair = M.toHex(pureCircuits.pairNullifier(this.sk, pk));
    this.stage = onStage ?? null;
    let res: TxOutcome;
    try {
      onStage?.('prove');
      res = await this.serial(() =>
        this.call(
          'signal',
          'member',
          async () => {
            // Read again in turn: a transaction ahead of this one may have used a slot, or sealed for them.
            await this.read();
            const fl = fastLedger(this.l!, this.prev!);
            if (M.alreadySignalled(fl, this.sk, pk)) throw new PlainError('You already sealed a half for them.');
            if (M.nextFreeSlot(fl, this.sk) === undefined) throw new PlainError('All eight of your halves are sealed.');
            const prepared = M.prepareSignal(this.ps(), fl, pk);
            const sig = prepared.outgoing[prepared.outgoing.length - 1]!;
            // Saved before anything is sent. If this tab closes while the seal is in flight, the record is already here.
            this.putOutgoing({ ...sig, pending: Date.now() });
            this.own.add(M.toHex(pureCircuits.inboxTag(pureCircuits.dh(pk, sig.ephemeral))));
            this.own.add(M.toHex(pureCircuits.slotNullifier(this.sk, BigInt(sig.slot))));
            this.own.add(nPair);
            return prepared;
          },
          [],
          `Sealing a half for @${target}`,
          { landed: (s) => s.spent.has(nPair), onUnsent: () => this.dropPending(pk) },
        ),
      );
      onStage?.('filed');
    } finally {
      this.stage = null;
    }
    if (res.pending) return { sealed: true, pending: true, followUp: 'It was sent and is still confirming on Midnight. This page picks it up when it lands.' };
    // The seal is on chain. Everything from here is a follow-up: a failure is a note on the result, not a failed seal.
    let mutualWith: string | undefined;
    try {
      await this.read();
      onStage?.('sync');
      mutualWith = (await this.sync()).mutualWith;
      if (!mutualWith && this.l && M.isMutual(this.l, this.sk, pk)) mutualWith = target;
    } catch (e) {
      console.warn('[cleave] the seal landed; the follow-up did not finish', e);
      const owed = this.status.pending.respond + this.status.pending.confirm;
      const followUp = owed
        ? `${owed} answer${owed === 1 ? '' : 's'} still to send. Press “Check new seals” when you’re ready.`
        : 'The follow-up check didn’t finish. It runs again the next time you check.';
      return { sealed: true, followUp, ...(mutualWith ? { mutualWith } : {}) };
    }
    return mutualWith ? { sealed: true, mutualWith } : { sealed: true };
  }

  /** The respond/confirm transactions this device owes. Each one needs a Lace approval, so the UI runs this on a click or right after a seal. One run at a time: a second call joins the first. */
  sync = oneAtATime(
    () => this.runSync(),
    (syncing) => this.patch({ syncing }),
  );

  private async runSync(): Promise<{ mutualWith?: string }> {
    this.requireWallet();
    let mutualWith: string | undefined;
    for (let round = 0; round < 6; round++) {
      await this.read();
      const s = this.prev!;
      const l = fastLedger(this.l!, s);
      const todo = M.pendingActions(l, this.ps(), this.recoverOpts(s));
      if (!todo.length) break;
      const a = todo[0]!;
      const who = s.directory.find((d) => M.samePoint(d.publicKey, a.sig.target))?.handle ?? 'them';
      let res: TxOutcome;
      if (a.kind === 'confirm') {
        const id = M.toHex(pureCircuits.matchId(M.pairSecret(this.sk, a.sig.target)));
        this.own.add(id);
        res = await this.serial(() =>
          this.call('confirm', 'member', M.prepareConfirm(this.ps(), a.sig), [], `Recording the match with @${who}`, {
            landed: (x) => x.matches.has(id),
            onUnsent: () => this.own.delete(id),
          }),
        );
        mutualWith = who;
      } else {
        const prepared = M.prepareRespond(this.ps(), l, a.sig);
        const sk = this.sk;
        const sPair = M.pairSecret(sk, a.sig.target);
        const real = M.unanswered(l, sk, a.sig.target).slice(0, M.INCOMING);
        const tag = real.length ? M.toHex(M.answerTag(real[0]!, sk, sPair)) : undefined;
        this.ownRespond = true;
        res = await this.serial(() =>
          this.call('respond', 'member', prepared, [], `Answering ${a.count} sealed half${a.count === 1 ? '' : 'ves'}`, {
            ...(tag ? { landed: (x: Snap) => x.responses.has(tag) } : {}),
            onUnsent: () => {
              this.ownRespond = false;
            },
          }),
        );
      }
      // Sent but not seen yet: the next round would only find the same work. The next read picks it up.
      if (res.pending) break;
    }
    await this.refresh().catch(() => {});
    return mutualWith ? { mutualWith } : {};
  }

  // -- conversations: off chain, no Lace. Only the member key in this browser.

  chatThread(handle: string): ChatThread {
    return this.chat?.thread(handle) ?? emptyThread(handle);
  }

  /**
   * Seals a message to a match and publishes it to the relays. A file is sealed for the pair and uploaded to the file
   * host first, with the same steps and messages as a note's file, and reused if the send is tried again. Nothing is
   * published if any step fails.
   */
  async sendChat(handle: string, text: string, file?: Attachment, onStage?: (stage: string) => void): Promise<string | undefined> {
    if (!this.status.joined) throw new Error('Join the room first.');
    const chat = this.chat;
    const them = chat?.pkOf(handle);
    if (!chat || !them) throw new Error(`You and @${handle} haven’t matched. Conversations open after a match.`);
    // Checked from its bytes: a renamed or oversized file throws a sentence here, before anything is sealed.
    const a = file ? toAttachment(file.name, file.bytes) : undefined;
    const problems = chatProblems(text, a ? pendingRef(a) : undefined);
    if (problems.length) throw new Error(problems.join(' '));
    let ref: FileRef | undefined;
    let parkedKey: string | undefined;
    if (a) {
      try {
        const p = await this.park('chat', handle, them, a, (s) => onStage?.(s));
        ref = p.ref;
        parkedKey = p.key;
      } catch (e) {
        throw fileStepError(e);
      }
    }
    if (this.chat !== chat) throw new Error('The seat changed. Nothing was sent.');
    const id = await chat.send(handle, text, ref);
    // In the thread now: a retry resends that same event, so the parked file is no longer needed here.
    if (parkedKey) this.parked.delete(parkedKey);
    return id;
  }

  async retryChat(handle: string, id: string): Promise<void> {
    await this.chat?.retry(handle, id);
  }

  markChatRead(handle: string): void {
    this.chat?.markRead(handle);
  }

  /** Fetches the sealed file a message points at and opens it on this device. The ref in the message is checked before decrypting. */
  async openChatFile(handle: string, id: string): Promise<Attachment> {
    const them = this.chat?.pkOf(handle);
    const m = this.chat?.message(handle, id);
    if (!them || !m) throw new Error('That message isn’t in this conversation.');
    if (!m.file) throw new Error('This message has no file attached.');
    let blob: Uint8Array | undefined;
    try {
      blob = await this.host.get(m.file.ref);
    } catch (e) {
      throw new Error(e instanceof TypeError ? 'Could not reach the file host. Check your connection and try again.' : (e as Error).message);
    }
    if (!blob) throw new Error('The file is no longer on the file host. Sealed files are kept for 90 days.');
    return openFile(this.sk, them, m.from === 'me' ? this.me().pk : them, blob, m.file);
  }

  // -- stamps: a permanent record that a member of a match stamped a file. One Lace transaction each.

  /** The public key of a member we could share a pair with, from the last read. */
  private pkOf(handle: string): JubjubPoint {
    const d = this.prev?.directory.find((x) => x.handle === handle);
    if (!d || M.samePoint(d.publicKey, this.me().pk)) throw new Error(`@${handle} is not in the room.`);
    return d.publicKey;
  }

  /** SHA-256 of a file's plaintext, once per file. */
  private digest(file: Attachment): Promise<Uint8Array> {
    let p = this.digests.get(file.bytes);
    if (!p) {
      p = fileDigest(file.bytes);
      this.digests.set(file.bytes, p);
      p.catch(() => this.digests.delete(file.bytes));
    }
    return p;
  }

  /** Where each member's stamp of `digest` for the pair would be, as hex. Both are watched from now on, so the feed can date them. */
  private stampKeys(them: JubjubPoint, digest: Uint8Array): { mine: string; theirs: string } {
    const k = `${M.pointKey(them)}|${M.toHex(digest)}`;
    let keys = this.stampKeyMemo.get(k);
    if (!keys) {
      keys = { mine: stampKeyHex(this.sk, them, this.me().pk, digest), theirs: stampKeyHex(this.sk, them, them, digest) };
      this.stampKeyMemo.set(k, keys);
    }
    this.watched.add(keys.mine);
    this.watched.add(keys.theirs);
    return keys;
  }

  private setStampMark(key: string, mark: StampMark, overwrite: boolean) {
    if (!mark.block || (!overwrite && this.stampBlocks.get(key)?.block)) return;
    this.stampBlocks.set(key, { ...mark });
    saveStampBlocks(this.stampBlocks);
  }

  private markOf(key: string): StampMark {
    const m = this.stampBlocks.get(key);
    return m ? { ...m } : {};
  }

  /** Who stamped `file` for the pair, from the last ledger read: no request. The block and time show when this browser knows them. */
  async stampStatus(handle: string, file: Attachment): Promise<StampStatus> {
    const l = this.l;
    if (!l) throw new Error('The room hasn’t loaded yet. Try again in a moment.');
    const them = this.pkOf(handle);
    const d = await this.digest(file);
    const keys = this.stampKeys(them, d);
    const s = pairStamps(l, this.sk, them, d);
    return { digestHex: M.toHex(d), ...(s.mine ? { mine: this.markOf(keys.mine) } : {}), ...(s.theirs ? { theirs: this.markOf(keys.theirs) } : {}) };
  }

  /**
   * Stamps `file` for the pair: one transaction, in turn with the others. The digest goes in as the circuit's private
   * argument; the block comes back with the transaction, so this browser can date its own stamp without asking anyone.
   */
  async stampFile(handle: string, file: Attachment, onStage?: (s: SealStage | string) => void): Promise<StampStatus> {
    if (!this.status.joined) throw new Error('Join the room first.');
    if (!this.stampOn) throw new Error('This room doesn’t take stamps yet.');
    this.requireWallet();
    const d = await this.digest(file);
    try {
      await this.refresh();
    } catch {
      throw new Error('Could not read the room on Preview. Nothing was sent.');
    }
    const them = this.pkOf(handle);
    // The same checks the circuit makes, so a refusal costs no fee and no approval.
    const problem = stampProblem(this.l!, this.sk, them, d);
    if (problem === 'not-matched') throw new Error('Stamps are only for matches.');
    if (problem === 'already-stamped') throw new Error('You already stamped this file.');
    const keys = this.stampKeys(them, d);
    // Marked before sending, so the feed shows it as ours even if a poll reads the block first.
    this.own.add(keys.mine);
    this.stage = onStage ?? null;
    try {
      onStage?.('prove');
      const res = await this.serial(() =>
        this.call('stamp', 'member', prepareStamp(this.ps(), them), stampArgs(d), `Stamping a file for @${handle}`, {
          landed: (s) => s.notes.has(keys.mine),
          onUnsent: () => this.own.delete(keys.mine),
        }),
      );
      if (res.blockHeight) this.setStampMark(keys.mine, { block: res.blockHeight, at: res.blockTimestamp ?? Date.now() }, true);
      onStage?.('filed');
    } finally {
      this.stage = null;
    }
    // The stamp landed: say so with its block even if the re-read fails or the indexer hasn't caught up yet.
    await this.refresh().catch(() => {});
    const s = await this.stampStatus(handle, file).catch((): StampStatus => ({ digestHex: M.toHex(d) }));
    return s.mine ? s : { ...s, mine: this.markOf(keys.mine) };
  }

  /**
   * Finds the block a stamp landed in by binary search over past states on the public indexer, then that block's time.
   * The reads converge on the stamp's block, so the indexer learns which match this browser is checking: only on request.
   * Every read must succeed (readLedgerAtHeight throws on any indexer error), so a failed read can't steer the search to a wrong block.
   */
  async findStampBlock(handle: string, file: Attachment, who: 'me' | 'them'): Promise<{ block: number; at?: number } | undefined> {
    if (!this.l) throw new Error('The room hasn’t loaded yet. Try again in a moment.');
    const them = this.pkOf(handle);
    const d = await this.digest(file);
    const key = this.stampKeys(them, d)[who === 'me' ? 'mine' : 'theirs'];
    const known = this.stampBlocks.get(key);
    if (known?.block) return { block: known.block, ...(known.at ? { at: known.at } : {}) };
    let block: number | undefined;
    try {
      const index = stampIndexOf(this.sk, them, who === 'me' ? this.me().pk : them, d);
      block = await firstBlockWith((h) => readLedgerAtHeight(ROOM_ADDRESS, h), index, room.contract.blockHeight, Math.max(this.block, room.contract.blockHeight));
    } catch {
      throw new Error('Could not reach the indexer. Try again in a moment.');
    }
    if (block === undefined) return undefined;
    const t = await blockTime(PREVIEW.indexer, block);
    const mark = { block, ...(t ? { at: t.getTime() } : {}) };
    this.setStampMark(key, mark, true);
    this.emit();
    return mark;
  }
}
