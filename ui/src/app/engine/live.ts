// Live engine: Cleave's open demo room on Midnight Preview, through the Lace
// DApp connector. Proofs come from the wallet's proving provider (Lace's
// configured proof server), fees and submission go through Lace, and the ledger
// is read straight from the Preview indexer. The circuits, witnesses and SDK
// are the same ones the Sandbox and the Node tests use.
//
// Wallet wiring follows midnight-examples/examples/leaderboard/ui
// (BrowserLeaderboardManager.ts, in-memory-private-state-provider.ts),
// Copyright (C) Midnight Foundation, Apache-2.0.
// SPDX-License-Identifier: Apache-2.0
import './polyfills';
import { submitCallTx } from '@midnight-ntwrk/midnight-js-contracts';
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-js';
import { CostModel } from '@midnight-ntwrk/midnight-js-protocol/v9';
import { FetchZkConfigProvider } from '@midnight-ntwrk/midnight-js-fetch-zk-config-provider';
import { dappConnectorProofProvider, dappConnectorWalletProviders } from '@midnight-ntwrk/midnight-js-dapp-connector-proof-provider';
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import type { ConnectedAPI, InitialAPI } from '@midnight-ntwrk/dapp-connector-api';
import type { ProofProvider } from '@midnight-ntwrk/midnight-js-types';
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { Contract, pureCircuits, witnesses, type Ledger, type CleavePrivateState, type OutgoingSignal } from '../../../../contract/index';
import * as M from '../../../../src/cleave';
import { emptyProfile, encodeProfile, profileProblems, type Profile } from '../../../../src/profile';
import { noteIndex, noteLeft, noteProblems, pairNotes, sealNote, type Note } from '../../../../src/note';
import { httpFileHost, openFile, sealFile, toAttachment, type Attachment, type FileRef } from '../../../../src/file';
import { ROOM_CAST, roomAdminSecret } from '../../../../src/room-public';
import room from '../../../../deployments/preview-room.json';
import { PREVIEW, readLedgerAt } from '../ledger';
import { KeyCache, fastLedger, snapshot, type Me, type Snap } from './keycache';
import type { CircuitName, DirectoryRow, Engine, EngineView, FeedItem, LiveStatus, PairInfo, Person, SealStage } from './types';

export const ROOM_ADDRESS: string = room.contract.address;
const INDEXER_WS = 'wss://indexer.preview.midnight.network/api/v4/graphql/ws';
const POLL_MS = 8_000;
/** How long to wait for Lace's connect window before offering a retry. The request stays live, so a late approval still lands. */
const CONNECT_PATIENCE_MS = 25_000;
/** Lace's background worker falls asleep after ~30 s of silence, and then has to wake and re-sync before its window can draw. A light call every 20 s keeps it awake while this tab is open. */
const HEARTBEAT_MS = 20_000;
/** Members that exist for testing (the e2e script's self-admitted key) and stay out of the directory. */
const HIDDEN = new Set(['probe']);
/** Every circuit a member may call, in the order a new member is likely to need them. Their keys are fetched ahead. */
const MEMBER_CIRCUITS: CircuitName[] = ['signal', 'respond', 'confirm', 'leaveNote', 'setProfile'];

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        window.clearTimeout(t);
        resolve(v);
      },
      (e) => {
        window.clearTimeout(t);
        reject(e);
      },
    );
  });
}

/** Fetches each circuit's keys once per session and keeps them, so proving never waits on a 12–24 MB download it already did. */
class CachedZk extends FetchZkConfigProvider<CircuitName> {
  private memo = new Map<string, Promise<unknown>>();
  private once<T>(key: string, load: () => Promise<T>): Promise<T> {
    let p = this.memo.get(key) as Promise<T> | undefined;
    if (!p) {
      p = load();
      this.memo.set(key, p);
      p.catch(() => this.memo.delete(key));
    }
    return p;
  }
  override getProverKey(c: CircuitName) {
    return this.once(`p:${c}`, () => super.getProverKey(c));
  }
  override getVerifierKey(c: CircuitName) {
    return this.once(`v:${c}`, () => super.getVerifierKey(c));
  }
  override getZKIR(c: CircuitName) {
    return this.once(`z:${c}`, () => super.getZKIR(c));
  }
  /** Downloads the next circuits' keys in the background, one at a time. */
  async warm(circuits: CircuitName[]) {
    for (const c of circuits) {
      try {
        await this.getZKIR(c);
        await this.getVerifierKey(c);
        await this.getProverKey(c);
      } catch {
        /* the real call will retry and report it */
      }
    }
  }
}
const STORE_KEY = `mutual:live:v1:${ROOM_ADDRESS}`;

const CompiledMutual = CompiledContract.make('CleaveContract', Contract).pipe(
  CompiledContract.withWitnesses(witnesses),
  CompiledContract.withCompiledFileAssets('./managed/cleave'),
);

// ---- this browser's member identity ----------------------------------------

/** v1 layout. `drafts` (on-device notes, by target handle) is optional, so older saves and backups still load. */
type Saved = { v: 1; sk: string; handle?: string; outgoing: { tx: string; ty: string; e: string; slot: number }[]; drafts?: Record<string, Note> };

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

function toSaved(sk: bigint, handle: string | undefined, outgoing: readonly OutgoingSignal[], drafts: Record<string, Note>): Saved {
  return {
    v: 1,
    sk: sk.toString(16),
    handle,
    outgoing: outgoing.map((o) => ({ tx: o.target.x.toString(16), ty: o.target.y.toString(16), e: o.ephemeral.toString(16), slot: o.slot })),
    ...(Object.keys(drafts).length ? { drafts } : {}),
  };
}

function fromSaved(s: Saved): { sk: bigint; handle?: string; outgoing: OutgoingSignal[]; drafts: Record<string, Note> } {
  return {
    sk: BigInt(`0x${s.sk}`),
    handle: s.handle,
    outgoing: s.outgoing.map((o) => ({
      target: { x: BigInt(`0x${o.tx}`), y: BigInt(`0x${o.ty}`) } as JubjubPoint,
      ephemeral: BigInt(`0x${o.e}`),
      slot: o.slot,
    })),
    drafts: cleanDrafts(s.drafts),
  };
}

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
      return IDBKeyRange.bound(prefix, `${prefix}\uffff`);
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
  fileStore('readwrite', (s) => s.delete(IDBKeyRange.bound(fileKey(''), `${fileKey('')}\uffff`)));

const saveDraftFile = (handle: string, a: Attachment) =>
  fileStore('readwrite', (s) => s.put({ name: a.name, kind: a.kind, bytes: a.bytes }, fileKey(handle)));
const dropDraftFile = (handle: string) => fileStore('readwrite', (s) => s.delete(fileKey(handle)));

/** A stand-in ref, so noteProblems() can check the text and contact of a note whose file isn't sealed yet. */
const pendingRef = (a: Attachment): FileRef => ({ ref: '0'.repeat(32), kind: a.kind, kb: Math.max(1, Math.ceil(a.bytes.length / 1024)) });

/** A failure before the transaction (sealing or uploading the file), already in plain words. explain() is for Lace and the proof server. */
class FileStepError extends Error {}

function fileStepError(e: unknown): FileStepError {
  // fetch() rejects with a TypeError when the host can't be reached at all.
  if (e instanceof TypeError) return new FileStepError('Could not reach the file host. Check your connection and try again. Nothing was sent.');
  // AbortSignal.timeout() in httpFileHost.
  if ((e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError')
    return new FileStepError('The upload took too long. Check your connection and try again. Nothing was sent.');
  // The host's reply wasn't JSON (a proxy page, a dev server without /api/file).
  if (e instanceof SyntaxError) return new FileStepError('The file host gave an answer this app can’t read. Nothing was sent.');
  const msg = e instanceof Error ? e.message : String(e);
  if (/\(429\)/.test(msg)) return new FileStepError('Too many uploads from this network. Try again in a few minutes. Nothing was sent.');
  return new FileStepError(/nothing was sent/i.test(msg) ? msg : `${msg.replace(/\.?$/, '.')} Nothing was sent.`);
}

// ---- providers ---------------------------------------------------------------

/** Private state lives in this tab's memory. The durable part (key and outgoing signals) is in localStorage, above. */
function memoryPrivateStateProvider() {
  const states = new Map<string, Map<string, unknown>>();
  const keys = new Map<string, unknown>();
  const unsupported = (m: string) => async (): Promise<never> => {
    throw new Error(`${m} is not supported here`);
  };
  return {
    forContract(address: string) {
      const a = address.toLowerCase();
      const scoped = () => {
        let m = states.get(a);
        if (!m) states.set(a, (m = new Map()));
        return m;
      };
      return {
        contractAddress: a,
        set: async (id: string, s: unknown) => void scoped().set(id, s),
        get: async (id: string) => states.get(a)?.get(id) ?? null,
        remove: async (id: string) => void states.get(a)?.delete(id),
        clear: async () => void states.delete(a),
        exportPrivateStates: unsupported('exportPrivateStates'),
        importPrivateStates: unsupported('importPrivateStates'),
      };
    },
    clearAll: async () => states.clear(),
    setSigningKey: async (a: string, k: unknown) => void keys.set(a, k),
    getSigningKey: async (a: string) => keys.get(a) ?? null,
    removeSigningKey: async (a: string) => void keys.delete(a),
    clearSigningKeys: async () => keys.clear(),
    exportSigningKeys: unsupported('exportSigningKeys'),
    importSigningKeys: unsupported('importSigningKeys'),
  };
}

/** Shown when the room's ledger can't be read: the indexer is down, or the room address points at an older contract. */
const READ_FAIL = 'Could not read the room on Preview. The indexer may be down, or the room is on an older contract. Sandbox works without it.';

/** Turns wallet and proof-server failures into sentences a person can act on. */
export function explain(e: unknown): string {
  const err = e as { code?: string; reason?: string; message?: string; cause?: unknown };
  // The SDK wraps the wallet's failure: read the whole cause chain, not just the top message.
  const chain: string[] = [];
  for (let c: unknown = e, i = 0; c && i < 5; c = (c as { cause?: unknown }).cause, i++) {
    const x = c as { code?: string; reason?: string; message?: string };
    chain.push(`${x.code ?? ''} ${x.reason ?? ''} ${x.message ?? (typeof c === 'string' ? c : '')}`);
  }
  const msg = chain.join(' | ');
  // Keep the full error in the console: Lace's reasons are the only clue when a transaction fails.
  console.error('[cleave] Lace / proof error', e);
  const raw = (err?.reason || err?.message || String(e)).trim().slice(0, 200);
  if (err?.code === 'PermissionRejected') return 'Lace did not grant access to this site. Connect again and approve.';
  if (/user (rejected|declined|denied|cancel)|rejected by (the )?user|cancell?ed by (the )?user/i.test(msg))
    return 'You declined in Lace. Nothing was sent.';
  if (err?.code === 'Disconnected' || /disconnected/i.test(msg)) return 'Lace disconnected. Connect again.';
  if (/\b429\b|Too Many Requests|job capacity/i.test(msg)) return 'The proof server is busy. Try again in a few seconds.';
  if (/Not a member/i.test(msg)) return 'This key is not in the room yet. Join first.';
  if (/Handle already taken/i.test(msg)) return 'That handle is taken. Pick another.';
  if (/already signalled|already sealed for them/i.test(msg)) return 'You already sealed a half for them.';
  if (/No signal slots left|No seals left|slot already used/i.test(msg)) return 'All eight of your halves are sealed.';
  if (/Not a match/i.test(msg)) return 'Notes can only be sent after a match.';
  if (/Note already left/i.test(msg)) return 'You already sent your note for this match. Each side sends one.';
  if (/haven't sealed for them|haven’t sealed for them/i.test(msg)) return 'This key has no seal for them on the ledger.';
  if (/Failed to fetch|NetworkError|ECONNREFUSED|6300/i.test(msg)) return 'Could not reach the proof server. In Lace, set Settings › Midnight › Proof server to Local (localhost:6300) and make sure it is running.';
  if (/proveTx rejected|ZKArtifactNotFound|not a contract key location/i.test(msg))
    return 'Your proof server could not prove this transaction. Reload the page and try again. If it fails again, check that Lace › Settings › Midnight › Proof server points to a running proof server (9.x).';
  if (/insufficient|not enough|dust|fee/i.test(msg)) return 'Your Lace wallet has no tDUST to pay fees yet. Generate tDUST in Lace, then try again.';
  if (err?.code === 'Rejected') return `Lace rejected the transaction: ${raw || 'no reason given'}. Nothing was sent.`;
  return `${err?.code ? err.code + ': ' : ''}${raw}`;
}

function findLace(): InitialAPI | undefined {
  const all = (window as unknown as { midnight?: Record<string, unknown> }).midnight;
  if (!all) return undefined;
  const wallets = Object.values(all).filter(
    (w): w is InitialAPI => !!w && typeof w === 'object' && 'apiVersion' in w && /^4\./.test(String((w as InitialAPI).apiVersion)),
  );
  return wallets.find((w) => w.rdns === 'io.lace.wallet') ?? wallets[0];
}

// ---- the ledger as a feed ----------------------------------------------------

const shortHex = (x: string) => `${x.slice(0, 4)}…${x.slice(-4)}`;

// ---- the engine --------------------------------------------------------------

export class LiveEngine implements Engine {
  private listeners = new Set<() => void>();
  private sk: bigint;
  private handle: string | undefined;
  private outgoing: OutgoingSignal[];
  /** Note drafts by target handle. Saved with the key on this device; never sent until leaveNote(). */
  private drafts: Record<string, Note>;
  /** Draft files by target handle: IndexedDB mirrored here, so draftFile() is synchronous. Never sent until leaveNote(). */
  private draftFiles = new Map<string, Attachment>();
  /** Handles whose draft file changed before IndexedDB finished loading: the load must not overwrite them. */
  private touchedFiles = new Set<string>();
  /** Where sealed files are parked: this site's /api/file. It only ever sees padded ciphertext. */
  private host = httpFileHost(`${window.location.origin}/api/file`, fetch.bind(window));
  /** Hashes and DH points the view reads on every render (it re-renders on every status change), computed once per key. */
  private keys = new KeyCache();
  private pkMemo: Me | null = null;
  private l: Ledger | null = null;
  private block = 0;
  private prev: Snap | null = null;
  private feed: FeedItem[] = [];
  private feedId = 0;
  private own = new Set<string>();
  private ownRespond = false;
  private providers: Record<string, unknown> | null = null;
  private stage: ((s: SealStage) => void) | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private timer = 0;
  private api: ConnectedAPI | null = null;
  private beat = 0;
  private connectAttempt = 0;
  private connectTimer = 0;
  private status: LiveStatus;
  private view: EngineView;

  constructor() {
    const saved = loadSaved();
    const id = saved ? fromSaved(saved) : { sk: M.randomScalar(), handle: undefined, outgoing: [] as OutgoingSignal[], drafts: {} as Record<string, Note> };
    this.sk = id.sk;
    this.handle = id.handle;
    this.outgoing = id.outgoing;
    this.drafts = id.drafts;
    if (!saved) this.save();
    this.status = {
      wallet: findLace() ? 'disconnected' : 'no-wallet',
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
    // Lace injects window.midnight a moment after page load.
    window.setTimeout(() => {
      if (this.status.wallet === 'no-wallet' && findLace()) this.patch({ wallet: 'disconnected' });
    }, 1200);
  }

  async init(): Promise<void> {
    await this.refresh().catch((e) => {
      // A failed read is not a wallet problem, so it stays out of the Lace error log.
      console.warn('[cleave] could not read the room on Preview', e);
      this.patch({ error: READ_FAIL });
    });
    this.timer = window.setInterval(() => void this.refresh().catch(() => {}), POLL_MS);
  }

  dispose() {
    window.clearInterval(this.timer);
    window.clearInterval(this.beat);
    window.clearTimeout(this.connectTimer);
  }

  // -- persistence

  private save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(toSaved(this.sk, this.handle, this.outgoing, this.drafts)));
    } catch {
      /* storage blocked; this session still works and the key just won't survive a reload */
    }
  }

  // Backups carry the key, signals and note drafts only. Draft files stay in this browser's IndexedDB.
  exportIdentity(): string {
    return JSON.stringify({ room: ROOM_ADDRESS, ...toSaved(this.sk, this.handle, this.outgoing, this.drafts) }, null, 2);
  }

  /** Restores a seat from a backup made by exportIdentity(). Resolves with whether that key is in the room. */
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
    let id: ReturnType<typeof fromSaved>;
    try {
      id = fromSaved(s);
    } catch {
      throw new Error(bad);
    }
    if (this.status.txInFlight) throw new Error('Wait for the current transaction to finish.');
    // Draft files belong to the seat that wrote them: a different key starts without them.
    if (id.sk !== this.sk) {
      this.draftFiles.clear();
      void clearDraftFiles();
    }
    this.useIdentity(id);
    this.save();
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
    this.useIdentity({ sk: M.randomScalar(), handle: undefined, outgoing: [], drafts: {} });
    this.save();
    await this.refresh().catch(() => {});
  }

  /** Switches the engine to another identity and forgets everything tied to the old one. */
  private useIdentity(id: { sk: bigint; handle?: string; outgoing: OutgoingSignal[]; drafts: Record<string, Note> }) {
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
    this.patch({ joined: false, handle: id.handle, pending: { respond: 0, confirm: 0 } });
  }

  /** This browser's key with its public point, recomputed only when the key changes (import). */
  private me(): Me {
    if (this.pkMemo?.sk !== this.sk) this.pkMemo = { sk: this.sk, pk: M.publicKey(this.sk) };
    return this.pkMemo;
  }

  private ps(): CleavePrivateState {
    return { secretKey: this.sk, outgoing: this.outgoing };
  }

  // -- reading

  private async refresh(): Promise<void> {
    const { ledger: l, block } = await readLedgerAt(ROOM_ADDRESS);
    this.l = l;
    this.block = block;
    const myPk = this.me().pk;
    const next = snapshot(l);
    const entry = next.directory.find((d) => M.samePoint(d.publicKey, myPk));
    if (entry && entry.handle !== this.handle) {
      this.handle = entry.handle;
      this.save();
    }
    if (this.prev) {
      const item = this.diff(this.prev, next, block);
      if (item) this.feed = [item, ...this.feed].slice(0, 40);
    }
    this.prev = next;
    const todo = entry ? M.pendingActions(fastLedger(l, next), this.ps()) : [];
    this.patch({
      joined: !!entry,
      handle: this.handle,
      pending: { respond: todo.filter((t) => t.kind === 'respond').length, confirm: todo.filter((t) => t.kind === 'confirm').length },
      lastRead: Date.now(),
      // A later read that works clears the first one's failure.
      ...(this.status.error === READ_FAIL ? { error: undefined } : {}),
    });
  }

  private diff(a: Snap, b: Snap, block: number): FeedItem | null {
    const bits: FeedItem['bits'] = [];
    let mine = false;
    const add = (label: string, x: { has(k: string): boolean }, y: Iterable<string>) => {
      for (const v of y)
        if (!x.has(v)) {
          bits.push({ label, hex: shortHex(v) });
          if (this.own.has(v)) mine = true;
        }
    };
    add('envelope', a.inbox, b.inbox.keys());
    add('nullifier', a.spent, b.spent);
    add('response', a.responses, b.responses);
    add('match id', a.matches, b.matches);
    let newNotes = 0;
    for (const [k, v] of b.notes)
      if (!a.notes.has(k)) {
        newNotes++;
        bits.push({ label: 'note index', hex: shortHex(k) }, { label: `ciphertext (${v.length / 2} B)`, hex: shortHex(v) });
        if (this.own.has(k)) mine = true;
      }
    let profileChanged = false;
    let myProfileChanged = false;
    const myKey = this.keys.profileKey(this.me().pk);
    for (const [k, v] of b.profiles)
      if (a.profiles.get(k) !== v) {
        profileChanged = true;
        if (k === myKey) myProfileChanged = true;
        bits.push({ label: 'profile key', hex: shortHex(k) }, { label: 'profile (public)', hex: shortHex(v) });
      }
    const grew = b.members > a.members;
    if (!bits.length && !grew) return null;
    const circuit: CircuitName =
      b.matches.size > a.matches.size
        ? 'confirm'
        : b.inbox.size > a.inbox.size
          ? 'signal'
          : grew
            ? 'admit'
            : newNotes > 0
              ? 'leaveNote'
              : profileChanged
                ? 'setProfile'
                : 'respond';
    // Only this key can rewrite its own profile, so a change there is ours.
    if (circuit === 'setProfile' && myProfileChanged) mine = true;
    if (circuit === 'respond' && this.ownRespond) {
      mine = true;
      this.ownRespond = false;
    }
    if (circuit === 'admit' && this.own.has('admit')) {
      mine = true;
      this.own.delete('admit');
    }
    return { id: ++this.feedId, block, circuit, bits, mine };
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
      ...(joined ? { myProfile: this.keys.profile(l, myPk) ?? emptyProfile() } : {}),
      stats: { members: l.members, signals: l.signals, matches: l.matchCount },
      feed: this.feed.map((f) => ({ ...f })),
      block: this.block,
      busy: this.status.txInFlight,
      live,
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
    await this.refresh();
  }

  // -- the wallet

  /** Call it straight from a click: the Lace popup needs the user gesture, so nothing is awaited before connect(). */
  connect(): Promise<void> {
    const w = findLace();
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
      this.patch({ wallet: 'error', error: explain(e) });
      return Promise.resolve();
    }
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
        this.patch({ wallet: 'error', error: explain(e) });
      });
  }

  /** Forget a connection Lace has dropped, so the next click connects afresh. */
  private dropWallet(error: string | undefined) {
    window.clearInterval(this.beat);
    this.api = null;
    this.providers = null;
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
    // Keys live under a content hash, so a cached file from an older build can never be used.
    const zk = new CachedZk(`${window.location.origin}/zk/${__ZK_TAG__}`, { fetchFunc: fetch.bind(window) });
    const proof = await dappConnectorProofProvider(api, zk, CostModel.initialCostModel());
    // Watch the two calls that open Lace, so the status line can say "Approve in Lace" at the right moment.
    const watched = new Proxy(api, {
      get: (t, k, r) => {
        const v = Reflect.get(t, k, r) as unknown;
        if (typeof v !== 'function') return v;
        const fn = v as (...a: unknown[]) => Promise<unknown>;
        if (k === 'balanceUnsealedTransaction')
          return (...a: unknown[]) => {
            this.setStage('Approve in Lace. Its window opens by itself');
            return fn.apply(t, a);
          };
        if (k === 'submitTransaction')
          return (...a: unknown[]) => {
            this.setStage('Sending to Midnight');
            return fn.apply(t, a).then((res) => {
              this.setStage('Waiting for the next block');
              return res;
            });
          };
        return fn.bind(t);
      },
    });
    const { walletProvider, midnightProvider } = await dappConnectorWalletProviders(watched);
    this.providers = {
      privateStateProvider: memoryPrivateStateProvider(),
      publicDataProvider: indexerPublicDataProvider(PREVIEW.indexer, INDEXER_WS, WebSocket as unknown as Parameters<typeof indexerPublicDataProvider>[2]),
      zkConfigProvider: zk,
      proofProvider: this.hookProofs(proof),
      walletProvider,
      midnightProvider,
      config: { networkId: 'preview', ttlSeconds: 3600 },
    };
    let address: string | undefined;
    try {
      address = (await api.getUnshieldedAddress()).unshieldedAddress;
    } catch {
      address = undefined;
    }
    this.patch({ wallet: 'connected', address, error: undefined });
    window.clearInterval(this.beat);
    this.beat = window.setInterval(() => void this.heartbeat(), HEARTBEAT_MS);
    // Fetch the keys the next transactions need now, while the person is still typing.
    void zk.warm(this.status.joined ? MEMBER_CIRCUITS : ['admit', ...MEMBER_CIRCUITS]);
  }

  /** Reports proving progress and retries the proof server's 429 (queue full) with backoff. */
  private hookProofs(base: ProofProvider): ProofProvider {
    return {
      supportedEras: (base as { supportedEras?: unknown }).supportedEras,
      proveTx: async (tx: unknown, cfg: unknown) => {
        this.stage?.('prove');
        this.setStage('Making your proof on this computer');
        for (let attempt = 0; ; attempt++) {
          try {
            const proven = await (base.proveTx as (t: unknown, c: unknown) => Promise<unknown>)(tx, cfg);
            this.stage?.('submit');
            this.setStage('Approve in Lace. Its window opens by itself');
            return proven;
          } catch (e) {
            if (attempt < 4 && /\b429\b|Too Many Requests|job capacity/i.test(String((e as Error)?.message ?? e))) {
              await new Promise((r) => setTimeout(r, 2_000 * 2 ** attempt));
              continue;
            }
            throw e;
          }
        }
      },
    } as unknown as ProofProvider;
  }

  // -- transactions

  /** One transaction at a time: Lace approves them in order, and the proof server queue stays small. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /**
   * One transaction through Lace. `prepare`, if given, runs inside the same in-flight status after the
   * wallet check and returns the call's arguments (leaveNote seals and uploads a file there). Its failures are
   * FileStepErrors and reach the person as they are; nothing is sent when it fails.
   */
  private async call(circuit: CircuitName, id: string, ps: CleavePrivateState, args: unknown[], label: string, prepare?: () => Promise<unknown[]>) {
    if (!this.providers || this.status.wallet !== 'connected') throw new Error('Connect Lace first.');
    this.patch({ txInFlight: true, txLabel: label, txStage: 'Checking Lace is awake', txSince: Date.now(), error: undefined });
    // A quick check first: it wakes Lace's worker now rather than at the approval, and catches a dropped connection.
    const s = this.api ? await withTimeout(this.api.getConnectionStatus(), 8_000).catch(() => null) : null;
    if (s?.status === 'disconnected') {
      this.patch({ txInFlight: false, txLabel: undefined, txStage: undefined });
      this.dropWallet('Lace disconnected. Connect again, then retry.');
      throw new Error('Lace disconnected. Connect again, then retry.');
    }
    try {
      if (prepare) args = await prepare();
      this.setStage('Building the transaction');
      const providers = this.providers as { privateStateProvider: ReturnType<typeof memoryPrivateStateProvider> };
      await providers.privateStateProvider.forContract(ROOM_ADDRESS).set(id, ps);
      const res = (await submitCallTx(this.providers as never, {
        compiledContract: CompiledMutual,
        contractAddress: ROOM_ADDRESS,
        privateStateId: id,
        circuitId: circuit,
        args,
      } as never)) as { public: { txHash: string; blockHeight: number } };
      return res.public;
    } catch (e) {
      const msg = e instanceof FileStepError ? e.message : explain(e);
      this.patch({ error: msg });
      throw new Error(msg);
    } finally {
      this.patch({ txInFlight: false, txLabel: undefined, txStage: undefined, txSince: undefined });
    }
  }

  async join(handle: string, profile: Profile): Promise<void> {
    const h = handle.trim().replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9._-]{2,24}$/.test(h)) throw new Error('Use 2–24 letters, digits, dots, dashes or underscores.');
    const p = normProfile(profile);
    const problems = profileProblems(p);
    if (problems.length) throw new Error(problems.join(' '));
    const cells = encodeProfile(p);
    await this.refresh();
    if (this.status.joined) return;
    if (this.l?.directory.member(M.handleBytes(h)) || HIDDEN.has(h)) throw new Error('That handle is taken. Pick another.');
    const adminSecret = await roomAdminSecret();
    this.own.add('admit');
    await this.serial(() => this.call('admit', 'room-admin', { adminSecret, outgoing: [] }, [M.handleBytes(h), M.publicKey(this.sk), cells], `Joining as @${h}`));
    this.handle = h;
    this.save();
    await this.refresh();
  }

  /** Rewrites this key's public profile: one transaction. The contract derives the slot from the secret key, so it can only ever be ours. */
  async setProfile(profile: Profile): Promise<void> {
    if (!this.status.joined) throw new Error('Join the room first.');
    const p = normProfile(profile);
    const problems = profileProblems(p);
    if (problems.length) throw new Error(problems.join(' '));
    const cells = encodeProfile(p);
    await this.serial(() => this.call('setProfile', 'member', this.ps(), [cells], 'Updating your profile'));
    await this.refresh();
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
    if (!this.providers || this.status.wallet !== 'connected') throw new Error('Connect Lace first.');
    await this.refresh();
    const l = this.l!;
    const entry = M.directory(l).find((d) => d.handle === handle);
    if (!entry) throw new Error(`@${handle} is not in the room.`);
    if (!M.isMutual(l, this.sk, entry.publicKey)) throw new Error(`You and @${handle} have not matched. Notes can only be sent after a match.`);
    if (noteLeft(l, this.sk, entry.publicKey)) throw new Error(`You already sent your note to @${handle}. Each side sends one.`);
    const them = entry.publicKey;
    // The match is on chain, so the file may leave this device now: sealed for the pair, then parked on the host.
    const prepare = async (): Promise<unknown[]> => {
      let out: Note = base;
      if (a) {
        try {
          this.setStage('Sealing your file');
          const { blob, file: ref } = await sealFile(this.sk, them, a);
          this.setStage('Uploading the sealed file');
          if ((await this.host.put(blob)) !== ref.ref) throw new Error('The file host stored something else.');
          out = { ...base, file: ref };
        } catch (e) {
          throw fileStepError(e);
        }
      }
      return [await sealNote(this.sk, them, out)];
    };
    // Marked before sending, so the feed shows it as ours even if a poll reads the block first.
    this.own.add(M.toHex(noteIndex(this.sk, them, M.publicKey(this.sk))));
    await this.serial(() => this.call('leaveNote', 'member', M.prepareNote(this.ps(), them), [], `Sending your note to @${handle}`, prepare));
    this.setDraftNote(handle, undefined);
    this.setDraftFile(handle, undefined);
    await this.refresh();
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

  async seal(target: string, onStage?: (s: SealStage) => void): Promise<{ mutualWith?: string }> {
    if (!this.status.joined) throw new Error('Join the room first.');
    await this.refresh();
    const l = this.l!;
    const entry = M.directory(l).find((d) => d.handle === target);
    if (!entry) throw new Error(`@${target} is not in the room.`);
    if (M.alreadySignalled(l, this.sk, entry.publicKey)) throw new Error('You already sealed a half for them.');
    const prepared = M.prepareSignal(this.ps(), l, entry.publicKey);
    const sig = prepared.outgoing[prepared.outgoing.length - 1]!;
    this.stage = onStage ?? null;
    try {
      onStage?.('prove');
      await this.serial(() => this.call('signal', 'member', prepared, [], `Sealing a half for @${target}`));
      // Keep the one-time key: it is needed later to confirm a match.
      this.outgoing = [...prepared.outgoing];
      this.save();
      this.own.add(M.toHex(pureCircuits.inboxTag(pureCircuits.dh(entry.publicKey, sig.ephemeral))));
      this.own.add(M.toHex(pureCircuits.slotNullifier(this.sk, BigInt(sig.slot))));
      this.own.add(M.toHex(pureCircuits.pairNullifier(this.sk, entry.publicKey)));
      onStage?.('filed');
      await this.refresh();
      onStage?.('sync');
      const r = await this.sync();
      await this.refresh();
      if (r.mutualWith) return r;
      return this.l && M.isMutual(this.l, this.sk, entry.publicKey) ? { mutualWith: target } : {};
    } finally {
      this.stage = null;
    }
  }

  /** The respond/confirm transactions this device owes. Each one needs a Lace approval, so the UI runs this on a click or right after a seal. */
  async sync(): Promise<{ mutualWith?: string }> {
    let mutualWith: string | undefined;
    for (let round = 0; round < 6; round++) {
      await this.refresh();
      const l = fastLedger(this.l!, this.prev!);
      const todo = M.pendingActions(l, this.ps());
      if (!todo.length) break;
      const a = todo[0]!;
      const who = this.prev!.directory.find((d) => M.samePoint(d.publicKey, a.sig.target))?.handle ?? 'them';
      if (a.kind === 'confirm') {
        await this.serial(() => this.call('confirm', 'member', M.prepareConfirm(this.ps(), a.sig), [], `Recording the match with @${who}`));
        this.own.add(M.toHex(pureCircuits.matchId(M.pairSecret(this.sk, a.sig.target))));
        mutualWith = who;
      } else {
        this.ownRespond = true;
        await this.serial(() => this.call('respond', 'member', M.prepareRespond(this.ps(), l, a.sig), [], `Answering ${a.count} sealed half${a.count === 1 ? '' : 'ves'}`));
      }
    }
    await this.refresh();
    return mutualWith ? { mutualWith } : {};
  }
}
