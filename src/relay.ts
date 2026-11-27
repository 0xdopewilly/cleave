// Nostr relays: where chat messages travel. A relay is a dumb public store that
// takes signed events over a WebSocket and hands them back to anyone who asks by
// author. Cleave uses it as a mailbox for the pair and nothing else:
//
//   event = { kind 30078, pubkey, created_at, tags [["d", random]], content, id, sig }
//   id    = SHA-256 of the NIP-01 serialization [0, pubkey, created_at, kind, tags, content]
//   sig   = BIP-340 Schnorr over id, by the pubkey's secret key
//
// chat.ts decides what goes in the event (a pair key, ciphertext). This file only
// moves events: it checks each one's id and signature before handing it on, keeps
// one socket per relay, reconnects with backoff and asks again for what it was
// subscribed to, under a fresh random subscription id each time.
//
// A relay sees the events, their timing, and the IP address of each connection:
// which socket published an event and which socket asked for which keys. It can
// drop or delay events; it can't forge or alter one, because every event is
// checked here. A relay that sends events that fail the check is cut off for ten
// minutes after STRIKES_MAX of them, so a hostile relay can't keep the tab busy
// with signature checks.
// SPDX-License-Identifier: Apache-2.0
//
// Browser-safe: WebSocket and @noble/* only. Works in browsers and in Node 24+,
// which has a global WebSocket.
import { schnorr } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

/** NIP-78 application data. Parameterized replaceable, so every message has its own "d" tag. */
export const CHAT_KIND = 30078;
/** Public relays that accept and return kind 30078. Publish to all, read from all, dedupe by id. */
export const CHAT_RELAYS: readonly string[] = Object.freeze([
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://nostr.mom',
  'wss://offchain.pub',
  'wss://relay.snort.social',
]);
/** Frames larger than this are dropped unread. A sealed message is under 9 KiB. */
export const MAX_FRAME = 64 * 1024;
/** How many stored events one request asks a relay for. Older ones are fetched page by page (see PAGE_MIN). */
export const HISTORY_LIMIT = 1000;
/** A history page with at least this many events may have been cut short by the relay's own cap: ask for the page before it. */
export const PAGE_MIN = 20;
/** At most this many older pages per subscription per connection. */
export const MAX_PAGES = 10;
/** Seconds between reconnect attempts: 1, 2, 4, 8, 16, then every 30. */
export const BACKOFF_S: readonly number[] = Object.freeze([1, 2, 4, 8, 16, 30]);
/** Events that fail the id or signature check (or frames that aren't JSON) a relay may send on one connection before it is cut off. */
export const STRIKES_MAX = 20;
/** How long a relay that was cut off waits before it is tried again. */
export const PENALTY_MS = 10 * 60_000;
/** After this long with no frame from a relay, it is asked something cheap to prove it is still there. */
export const IDLE_MS = 60_000;
/** How long that probe may go unanswered before the socket counts as dead and is reopened. */
export const PROBE_MS = 15_000;
/** First wait before asking again for a subscription the relay ended (CLOSED); doubles up to CLOSED_MAX_MS. */
const CLOSED_RETRY_MS = 5_000;
const CLOSED_MAX_MS = 5 * 60_000;
const PUBLISH_TIMEOUT_MS = 8000;
const CONNECT_TIMEOUT_MS = 10_000;
/** A connection that stayed up this long counts as healthy: the next failure retries after 1 s again. */
const HEALTHY_MS = 30_000;
/** How many (id, signature) pairs that failed the signature check are remembered, so a repeat costs no second check. */
const BAD_SIGS_MAX = 2048;

export interface NostrEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
}
export type UnsignedEvent = Omit<NostrEvent, 'id' | 'sig'>;

const HEX64 = /^[0-9a-f]{64}$/;
const HEX128 = /^[0-9a-f]{128}$/;

/** The NIP-01 serialization an event id is the hash of. */
export const serializeEvent = (e: UnsignedEvent): string => JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]);

/** The event id: SHA-256 of the NIP-01 serialization, as lowercase hex. */
export const eventId = (e: UnsignedEvent): string => bytesToHex(sha256(utf8ToBytes(serializeEvent(e))));

/** Signs `e` with the 32-byte secp256k1 secret key `sk`, whose x-only public key must be `e.pubkey`. */
export function signEvent(e: UnsignedEvent, sk: Uint8Array): NostrEvent {
  const id = eventId(e);
  const sig = bytesToHex(schnorr.sign(hexToBytes(id), sk));
  return { id, pubkey: e.pubkey, created_at: e.created_at, kind: e.kind, tags: e.tags.map((t) => [...t]), content: e.content, sig };
}

/** Events a transport checked and then froze: they can't have changed since, so checking them again is free. */
const checked = new WeakSet<object>();

/** Freezes an event that passed verifyEvent and remembers it as checked. */
function freezeChecked(ev: NostrEvent): NostrEvent {
  for (const t of ev.tags) Object.freeze(t);
  Object.freeze(ev.tags);
  checked.add(Object.freeze(ev));
  return ev;
}

/** Everything verifyEvent checks except the signature: the shape, and that the id is the hash of the rest. Cheap. Never throws. */
function shapeAndId(ev: unknown): ev is NostrEvent {
  try {
    if (typeof ev !== 'object' || ev === null || Array.isArray(ev)) return false;
    const e = ev as Record<string, unknown>;
    if (typeof e.id !== 'string' || !HEX64.test(e.id)) return false;
    if (typeof e.pubkey !== 'string' || !HEX64.test(e.pubkey)) return false;
    if (typeof e.sig !== 'string' || !HEX128.test(e.sig)) return false;
    if (typeof e.created_at !== 'number' || !Number.isSafeInteger(e.created_at) || e.created_at < 0) return false;
    if (typeof e.kind !== 'number' || !Number.isInteger(e.kind) || e.kind < 0 || e.kind > 65535) return false;
    if (typeof e.content !== 'string') return false;
    if (!Array.isArray(e.tags) || !e.tags.every((t) => Array.isArray(t) && t.every((v) => typeof v === 'string'))) return false;
    const u = { pubkey: e.pubkey, created_at: e.created_at, kind: e.kind, tags: e.tags as string[][], content: e.content };
    return eventId(u) === e.id;
  } catch {
    return false;
  }
}

/** The BIP-340 signature check alone, on an event shapeAndId accepted. About 4 ms on a laptop: the expensive part. */
function sigOk(ev: NostrEvent): boolean {
  try {
    return schnorr.verify(hexToBytes(ev.sig), hexToBytes(ev.id), hexToBytes(ev.pubkey));
  } catch {
    return false;
  }
}

/** Whether `ev` is a well-formed Nostr event whose id is its hash and whose signature is valid. Never throws. */
export function verifyEvent(ev: unknown): ev is NostrEvent {
  if (typeof ev === 'object' && ev !== null && checked.has(ev)) return true;
  return shapeAndId(ev) && sigOk(ev);
}

/** The value of the event's single "d" tag, or undefined if there are none or several. */
export function dTag(ev: Pick<NostrEvent, 'tags'>): string | undefined {
  const ds = ev.tags.filter((t) => t[0] === 'd');
  return ds.length === 1 && ds[0]!.length === 2 ? ds[0]![1] : undefined;
}

// ---- transports -------------------------------------------------------------

export interface RelayStatus {
  url: string;
  /** The socket is open and the relay is carrying every subscription (none of them ended by the relay). */
  up: boolean;
}

export interface SubscribeOptions {
  /**
   * Called when a relay has sent every stored event it has for the subscription (its EOSE, after any older
   * pages), once per relay per connection. Live events keep arriving after it.
   */
  onHistory?: (url: string) => void;
}

/** How chat events move. The app uses nostrTransport(); the Sandbox and the tests use MemoryTransport. */
export interface ChatTransport {
  /** Sends `ev` everywhere. Resolves with how many relays accepted it (OK true); 0 means nobody has it. Never rejects. */
  publish(ev: NostrEvent): Promise<number>;
  /**
   * Asks for every kind-30078 event by `authors`: stored ones first, then live ones as they arrive. Each event
   * reaches `onEvent` once per subscription, already checked with verifyEvent and frozen (so passing it to
   * openChat doesn't check the signature twice). `live` is true for an event a relay pushed after its stored
   * history: it reached the relay just now, whatever its created_at says. Returns the unsubscribe function.
   * To change `authors`, unsubscribe and subscribe again.
   */
  subscribe(authors: readonly string[], onEvent: (ev: NostrEvent, live: boolean) => void, opts?: SubscribeOptions): () => void;
  /** One entry per relay. */
  status(): RelayStatus[];
  /** Called whenever status() changes. Returns the function that stops it. */
  onStatus(cb: () => void): () => void;
  /** Closes every socket, stops reconnecting and drops all subscriptions. Pending publishes resolve with what they have. */
  close(): void;
}

const safely = (f: () => void): void => {
  try {
    f();
  } catch {
    // A listener's mistake must not break the transport.
  }
};

/** A subscription id that tells the relay nothing: fresh for every request, every relay and every connection. */
const wireId = (): string => bytesToHex(crypto.getRandomValues(new Uint8Array(8)));

// ---- in memory ----------------------------------------------------------------

interface MemorySub {
  authors: ReadonlySet<string>;
  onEvent: (ev: NostrEvent, live: boolean) => void;
  seen: Set<string>;
  live: boolean;
}

/** An in-memory relay: stores events, keeps the newest per (pubkey, kind, d) like a real one, and fans them out. */
export class MemoryBus {
  /** The bus every MemoryTransport uses unless given its own. */
  static readonly shared = new MemoryBus();
  readonly events = new Map<string, NostrEvent>();
  readonly subs = new Set<MemorySub>();

  /** Stores `ev` if it is valid and new. Returns whether a relay would answer OK true. */
  put(ev: NostrEvent): boolean {
    if (!verifyEvent(ev)) return false;
    if (this.events.has(ev.id)) return true;
    const d = ev.kind >= 30000 && ev.kind < 40000 ? (dTag(ev) ?? '') : undefined;
    if (d !== undefined) {
      for (const old of this.events.values()) {
        if (old.pubkey !== ev.pubkey || old.kind !== ev.kind || (dTag(old) ?? '') !== d) continue;
        if (old.created_at > ev.created_at || (old.created_at === ev.created_at && old.id < ev.id)) return true;
        this.events.delete(old.id);
      }
    }
    this.events.set(ev.id, copyEvent(ev));
    return true;
  }

  /** Stored events by `authors`, newest first, at most `limit`. */
  query(authors: ReadonlySet<string>, limit = HISTORY_LIMIT): NostrEvent[] {
    return [...this.events.values()]
      .filter((e) => e.kind === CHAT_KIND && authors.has(e.pubkey))
      .sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))
      .slice(0, limit);
  }
}

const copyEvent = (ev: NostrEvent): NostrEvent => ({ ...ev, tags: ev.tags.map((t) => [...t]) });

/** The Sandbox's relay: the same events and checks as the real ones, kept in memory, delivered asynchronously. */
export class MemoryTransport implements ChatTransport {
  private readonly bus: MemoryBus;
  private readonly latencyMs: number;
  private readonly mine = new Set<MemorySub>();
  private readonly listeners = new Set<() => void>();
  private closed = false;

  constructor(opts?: { latencyMs?: number; bus?: MemoryBus }) {
    this.bus = opts?.bus ?? MemoryBus.shared;
    this.latencyMs = Math.max(0, opts?.latencyMs ?? 0);
  }

  private later(f: () => void): void {
    setTimeout(() => {
      if (!this.closed) safely(f);
    }, this.latencyMs);
  }

  private deliver(sub: MemorySub, ev: NostrEvent, live: boolean): void {
    if (!sub.live || sub.seen.has(ev.id)) return;
    sub.seen.add(ev.id);
    // The bus only holds events that passed verifyEvent.
    const copy = freezeChecked(copyEvent(ev));
    safely(() => sub.onEvent(copy, live));
  }

  publish(ev: NostrEvent): Promise<number> {
    if (this.closed) return Promise.resolve(0);
    return new Promise((resolve) => {
      setTimeout(() => {
        if (this.closed || !this.bus.put(ev)) return resolve(0);
        const stored = this.bus.events.get(ev.id);
        if (stored) for (const sub of this.bus.subs) if (sub.authors.has(stored.pubkey) && stored.kind === CHAT_KIND) this.deliverLater(sub, stored);
        resolve(1);
      }, this.latencyMs);
    });
  }

  private deliverLater(sub: MemorySub, ev: NostrEvent): void {
    setTimeout(() => this.deliver(sub, ev, true), this.latencyMs);
  }

  subscribe(authors: readonly string[], onEvent: (ev: NostrEvent, live: boolean) => void, opts?: SubscribeOptions): () => void {
    if (this.closed) return () => {};
    const sub: MemorySub = { authors: new Set(authors), onEvent, seen: new Set(), live: true };
    this.mine.add(sub);
    this.bus.subs.add(sub);
    this.later(() => {
      // Everything it holds, oldest last as a relay sends it: no page limit in memory.
      for (const ev of this.bus.query(sub.authors, Infinity)) this.deliver(sub, ev, false);
      if (sub.live && opts?.onHistory) safely(() => opts.onHistory!('memory'));
    });
    return () => {
      sub.live = false;
      this.mine.delete(sub);
      this.bus.subs.delete(sub);
    };
  }

  status(): RelayStatus[] {
    return [{ url: 'memory', up: !this.closed }];
  }

  onStatus(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const sub of this.mine) {
      sub.live = false;
      this.bus.subs.delete(sub);
    }
    this.mine.clear();
    for (const cb of [...this.listeners]) safely(cb);
    this.listeners.clear();
  }
}

// ---- over WebSockets ------------------------------------------------------------

/**
 * The part of the WebSocket API used here. The browser's and Node's WebSocket both fit. The handlers take
 * `never` so that any handler signature is accepted; this file only assigns them.
 */
export interface WebSocketLike {
  onopen: ((ev: never) => unknown) | null;
  onmessage: ((ev: never) => unknown) | null;
  onclose: ((ev: never) => unknown) | null;
  onerror: ((ev: never) => unknown) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}
export type WebSocketCtor = new (url: string) => WebSocketLike;

interface Sub {
  /** The transport's own key for it. Never sent: each request to a relay goes under a fresh wireId(). */
  key: number;
  authors: ReadonlySet<string>;
  filter: { kinds: number[]; authors: string[]; limit: number };
  onEvent: (ev: NostrEvent, live: boolean) => void;
  onHistory?: (url: string) => void;
  /** Ids of events delivered, across every relay and connection. Only ids that passed verifyEvent go in. */
  seen: Set<string>;
}

/** What one request on one connection is for. */
type Wire =
  | {
      kind: 'live' | 'page';
      sub: Sub;
      /** Stored events this request returned before its EOSE. */
      n: number;
      /** The oldest created_at among them: the next page asks for events up to it. */
      oldest: number;
      /** Which older page this is: 0 for the live request. */
      page: number;
      /** The `until` this page asked with (inclusive, as NIP-01 has it). */
      until?: number;
      eose: boolean;
    }
  | { kind: 'probe' };

interface Publish {
  ev: NostrEvent;
  /** Relays that have not answered yet. */
  waiting: Set<Relay>;
  ok: number;
  /** Resolves `done` with `ok`. Safe to call more than once. */
  finish: () => void;
  done: Promise<number>;
}

type Timer = ReturnType<typeof setTimeout>;

/** One relay: a socket that is opened on demand and reopened after it drops, while there is work for it. */
class Relay {
  ws: WebSocketLike | undefined;
  /** The socket is open. */
  open = false;
  private attempt = 0;
  private retry: Timer | undefined;
  /** The relay was cut off for misbehaving: the retry timer is a penalty, and nothing cuts it short. */
  private penalized = false;
  private connectTimer: Timer | undefined;
  private openedAt = 0;
  /** Bad events (or unparseable frames) on this connection. */
  private strikes = 0;
  // Per connection:
  private readonly wires = new Map<string, Wire>();
  /** Each subscription's live request id on this connection. */
  private readonly live = new Map<Sub, string>();
  /** Subscriptions whose history this relay finished sending on this connection. */
  private readonly told = new Set<Sub>();
  /** Subscriptions the relay ended (CLOSED) and that are waiting to be asked again. */
  private readonly ended = new Map<Sub, { timer: Timer; attempt: number }>();
  private idleTimer: Timer | undefined;
  private probe: { id: string; timer: Timer } | undefined;

  constructor(
    readonly url: string,
    private readonly t: NostrTransportImpl,
  ) {}

  /** Open, and carrying every subscription. */
  get up(): boolean {
    return this.open && this.ended.size === 0;
  }

  /**
   * Opens the socket unless it is open or opening. While it waits to retry after a failure, `now` (a publish, a new
   * subscription, the device coming back online) cancels the wait, unless the relay is serving a penalty.
   */
  ensure(now = false): void {
    if (this.t.closed || this.ws) return;
    if (this.retry) {
      if (!now || this.penalized) return;
      clearTimeout(this.retry);
      this.retry = undefined;
    }
    this.connect();
  }

  private connect(): void {
    this.retry = undefined;
    this.penalized = false;
    if (this.t.closed) return;
    let ws: WebSocketLike;
    try {
      const WS = this.t.WS;
      if (!WS) throw new Error('No WebSocket here.');
      ws = new WS(this.url);
    } catch {
      this.dropped();
      return;
    }
    this.ws = ws;
    this.strikes = 0;
    this.connectTimer = setTimeout(() => {
      if (this.ws === ws && !this.open) {
        this.detach(ws);
        this.dropped();
      }
    }, CONNECT_TIMEOUT_MS);
    ws.onopen = () =>
      safely(() => {
        if (this.ws !== ws) return;
        clearTimeout(this.connectTimer);
        this.open = true;
        this.openedAt = Date.now();
        this.armIdle();
        for (const sub of this.t.subs.values()) this.req(sub);
        for (const p of this.t.pending.values()) if (p.waiting.has(this)) this.send(['EVENT', p.ev]);
        this.t.changed();
      });
    ws.onmessage = (m: { data?: unknown }) =>
      safely(() => {
        if (this.ws === ws) this.frame(m?.data);
      });
    ws.onclose = () =>
      safely(() => {
        if (this.ws !== ws) return;
        this.detach(ws, false);
        this.dropped();
      });
    ws.onerror = () => {};
  }

  /** Forgets everything tied to the current connection. */
  private resetConnection(): void {
    clearTimeout(this.connectTimer);
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    if (this.probe) clearTimeout(this.probe.timer);
    this.probe = undefined;
    for (const e of this.ended.values()) clearTimeout(e.timer);
    this.ended.clear();
    this.wires.clear();
    this.live.clear();
    this.told.clear();
  }

  /** Stops listening to `ws` and closes it. */
  private detach(ws: WebSocketLike, close = true): void {
    ws.onopen = ws.onmessage = ws.onclose = null;
    // Keep a no-op error handler: closing a socket that is still connecting makes Node's `ws` emit 'error'
    // afterwards, and an EventEmitter with no 'error' listener throws it and ends the process.
    ws.onerror = () => {};
    if (close) safely(() => ws.close());
    if (this.ws === ws) this.ws = undefined;
    this.resetConnection();
  }

  /** The socket is gone, or never came up. Retry later if anything still needs this relay. */
  private dropped(): void {
    const wasOpen = this.open;
    this.open = false;
    this.ws = undefined;
    // Only a session that stayed up resets the backoff: a relay that answers and then hangs up is not redialed every second.
    if (wasOpen && Date.now() - this.openedAt >= HEALTHY_MS) this.attempt = 0;
    if (!this.t.closed && this.t.needs(this)) {
      const delay = BACKOFF_S[Math.min(this.attempt, BACKOFF_S.length - 1)]! * 1000;
      this.attempt++;
      clearTimeout(this.retry);
      this.retry = setTimeout(() => this.connect(), delay);
    }
    if (wasOpen) this.t.changed();
  }

  /** Cuts the relay off for PENALTY_MS: it sent events that fail the checks. */
  private penalize(): void {
    const wasUp = this.open;
    if (this.ws) this.detach(this.ws);
    this.open = false;
    this.penalized = true;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => {
      this.retry = undefined;
      this.penalized = false;
      if (this.t.needs(this)) this.connect();
    }, PENALTY_MS);
    if (wasUp) this.t.changed();
  }

  private strike(): void {
    if (++this.strikes >= STRIKES_MAX) this.penalize();
  }

  send(msg: unknown[]): void {
    if (!this.ws || !this.open) return;
    const ws = this.ws;
    safely(() => ws.send(JSON.stringify(msg)));
  }

  /** Asks this relay for `sub` (its stored events, then live ones) under a fresh id. */
  req(sub: Sub): void {
    if (!this.open) return;
    const id = wireId();
    this.wires.set(id, { kind: 'live', sub, n: 0, oldest: Infinity, page: 0, eose: false });
    this.live.set(sub, id);
    this.send(['REQ', id, sub.filter]);
  }

  /** Stops asking this relay for `sub`, and for its older pages. */
  unreq(sub: Sub): void {
    for (const [id, w] of [...this.wires]) {
      if (w.kind === 'probe' || w.sub !== sub) continue;
      this.wires.delete(id);
      this.send(['CLOSE', id]);
    }
    this.live.delete(sub);
    this.told.delete(sub);
    const e = this.ended.get(sub);
    if (e) {
      clearTimeout(e.timer);
      this.ended.delete(sub);
      this.t.changed();
    }
  }

  /** The relay has sent everything it has for `sub`. */
  private historyDone(sub: Sub): void {
    if (this.told.has(sub) || !this.t.subs.has(sub.key)) return;
    this.told.add(sub);
    if (sub.onHistory) safely(() => sub.onHistory!(this.url));
  }

  // -- liveness: a socket can stay open long after the network under it is gone

  private armIdle(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.idle(), IDLE_MS);
  }

  private idle(): void {
    this.idleTimer = undefined;
    const ws = this.ws;
    if (!ws || !this.open || this.probe) return;
    if (!this.t.needs(this)) {
      // Nothing left to do here: close quietly, and open again when something needs it.
      this.detach(ws);
      this.open = false;
      this.t.changed();
      return;
    }
    // A request no event can match: any relay answers EOSE at once.
    const id = wireId();
    this.wires.set(id, { kind: 'probe' });
    this.send(['REQ', id, { ids: [bytesToHex(crypto.getRandomValues(new Uint8Array(32)))], limit: 1 }]);
    this.probe = {
      id,
      timer: setTimeout(() => {
        if (this.ws !== ws) return;
        this.detach(ws);
        this.dropped();
      }, PROBE_MS),
    };
  }

  /** Any frame proves the relay is there. */
  private alive(): void {
    if (this.probe) {
      clearTimeout(this.probe.timer);
      this.probe = undefined;
    }
    this.armIdle();
  }

  private frame(data: unknown): void {
    if (typeof data !== 'string' || data.length > MAX_FRAME) return;
    let msg: unknown;
    try {
      msg = JSON.parse(data);
    } catch {
      this.strike();
      return;
    }
    this.alive();
    if (!Array.isArray(msg) || typeof msg[0] !== 'string') return;
    const w = typeof msg[1] === 'string' ? this.wires.get(msg[1]) : undefined;
    switch (msg[0]) {
      case 'EVENT': {
        if (!w || w.kind === 'probe' || !this.t.subs.has(w.sub.key)) return;
        const sub = w.sub;
        const ev = msg[2] as Partial<NostrEvent> | null | undefined;
        if (typeof ev !== 'object' || ev === null) return;
        // Cheap checks first: events for someone else are dropped without hashing anything.
        if (typeof ev.id !== 'string' || ev.kind !== CHAT_KIND || typeof ev.pubkey !== 'string' || !sub.authors.has(ev.pubkey)) return;
        const stored = !w.eose;
        if (stored) w.n++;
        // Every relay sends the same events, and only ids that passed the checks are in `seen`.
        if (sub.seen.has(ev.id)) {
          if (stored && Number.isSafeInteger(ev.created_at) && ev.created_at! < w.oldest) w.oldest = ev.created_at!;
          return;
        }
        if (!shapeAndId(ev)) return this.strike();
        const bad = `${ev.id}${ev.sig}`;
        if (this.t.badSigs.has(bad)) return this.strike();
        if (!sigOk(ev)) {
          this.t.rememberBad(bad);
          return this.strike();
        }
        sub.seen.add(ev.id);
        if (stored && ev.created_at < w.oldest) w.oldest = ev.created_at;
        const ok = freezeChecked(ev);
        safely(() => sub.onEvent(ok, !stored));
        return;
      }
      case 'EOSE': {
        if (!w) return;
        const id = msg[1] as string;
        if (w.kind === 'probe') {
          this.wires.delete(id);
          this.send(['CLOSE', id]);
          return;
        }
        if (w.eose) return;
        w.eose = true;
        const sub = w.sub;
        if (w.kind === 'live' && this.ended.has(sub)) {
          // Asked again after a CLOSED, and accepted this time.
          clearTimeout(this.ended.get(sub)!.timer);
          this.ended.delete(sub);
          this.t.changed();
        }
        if (w.kind === 'page') {
          this.wires.delete(id);
          this.send(['CLOSE', id]);
        }
        // A page this full may have been cut short by the relay's own cap (often 500), so ask for the one before it,
        // until a page brings nothing older than it asked for. A short thread costs no extra request.
        if (w.n >= PAGE_MIN && w.page < MAX_PAGES && Number.isSafeInteger(w.oldest) && (w.until === undefined || w.oldest < w.until)) {
          const next = wireId();
          this.wires.set(next, { kind: 'page', sub, n: 0, oldest: Infinity, page: w.page + 1, until: w.oldest, eose: false });
          this.send(['REQ', next, { ...sub.filter, until: w.oldest }]);
          return;
        }
        this.historyDone(sub);
        return;
      }
      case 'OK': {
        if (typeof msg[1] !== 'string') return;
        const p = this.t.pending.get(msg[1]);
        if (!p || !p.waiting.delete(this)) return;
        if (msg[2] === true) p.ok++;
        if (p.waiting.size === 0) p.finish();
        return;
      }
      case 'CLOSED': {
        // The relay ended a request (a rate limit, a restriction, auth it wants). Ask again later; meanwhile the relay counts as down.
        if (!w) return;
        const id = msg[1] as string;
        this.wires.delete(id);
        if (w.kind === 'probe') return;
        const sub = w.sub;
        if (w.kind === 'page') {
          this.historyDone(sub);
          return;
        }
        if (this.live.get(sub) !== id || !this.t.subs.has(sub.key)) return;
        this.live.delete(sub);
        const attempt = (this.ended.get(sub)?.attempt ?? -1) + 1;
        clearTimeout(this.ended.get(sub)?.timer);
        const delay = Math.min(CLOSED_RETRY_MS * 2 ** attempt, CLOSED_MAX_MS);
        this.ended.set(sub, {
          attempt,
          timer: setTimeout(() => {
            if (this.open && this.t.subs.has(sub.key) && !this.live.has(sub)) this.req(sub);
          }, delay),
        });
        this.t.changed();
        return;
      }
      case 'NOTICE':
      default:
        return;
    }
  }

  shutdown(): void {
    clearTimeout(this.retry);
    this.retry = undefined;
    if (this.ws) this.detach(this.ws);
    this.resetConnection();
    this.open = false;
  }
}

class NostrTransportImpl implements ChatTransport {
  readonly relays: Relay[];
  readonly subs = new Map<number, Sub>();
  readonly pending = new Map<string, Publish>();
  readonly WS: WebSocketCtor | undefined;
  /** (id ‖ sig) of events whose signature failed: a relay that repeats one gets a strike without a second check. */
  readonly badSigs = new Set<string>();
  closed = false;
  private readonly timeoutMs: number;
  private readonly listeners = new Set<() => void>();
  private counter = 0;
  private readonly online = () => {
    for (const r of this.relays) if (this.needs(r)) r.ensure(true);
  };

  constructor(urls: readonly string[], opts?: { WebSocket?: WebSocketCtor; publishTimeoutMs?: number }) {
    this.relays = [...new Set(urls)].map((u) => new Relay(u, this));
    this.WS = opts?.WebSocket ?? (globalThis as unknown as { WebSocket?: WebSocketCtor }).WebSocket;
    this.timeoutMs = opts?.publishTimeoutMs ?? PUBLISH_TIMEOUT_MS;
    // Back online: reconnect now instead of waiting out the backoff.
    const g = globalThis as unknown as { addEventListener?: (type: string, f: () => void) => void };
    if (typeof g.addEventListener === 'function') safely(() => g.addEventListener!('online', this.online));
  }

  rememberBad(key: string): void {
    if (this.badSigs.size >= BAD_SIGS_MAX) this.badSigs.delete(this.badSigs.values().next().value as string);
    this.badSigs.add(key);
  }

  /** Whether `r` has anything to do: a live subscription, or an event it hasn't acknowledged. */
  needs(r: Relay): boolean {
    if (this.subs.size > 0) return true;
    for (const p of this.pending.values()) if (p.waiting.has(r)) return true;
    return false;
  }

  changed(): void {
    for (const cb of [...this.listeners]) safely(cb);
  }

  publish(ev: NostrEvent): Promise<number> {
    if (this.closed || this.relays.length === 0 || !verifyEvent(ev)) return Promise.resolve(0);
    const known = this.pending.get(ev.id);
    if (known) return known.done;
    const p: Publish = { ev: copyEvent(ev), waiting: new Set(this.relays), ok: 0, finish: () => {}, done: Promise.resolve(0) };
    p.done = new Promise<number>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      p.finish = () => {
        clearTimeout(timer);
        if (this.pending.get(p.ev.id) === p) this.pending.delete(p.ev.id);
        resolve(p.ok);
      };
      timer = setTimeout(p.finish, this.timeoutMs);
    });
    this.pending.set(p.ev.id, p);
    for (const r of this.relays) {
      if (r.open) r.send(['EVENT', p.ev]);
      else r.ensure(true);
    }
    return p.done;
  }

  subscribe(authors: readonly string[], onEvent: (ev: NostrEvent, live: boolean) => void, opts?: SubscribeOptions): () => void {
    const list = [...new Set(authors)].filter((a) => HEX64.test(a));
    if (this.closed || list.length === 0) return () => {};
    const sub: Sub = {
      key: ++this.counter,
      authors: new Set(list),
      filter: { kinds: [CHAT_KIND], authors: list, limit: HISTORY_LIMIT },
      onEvent,
      ...(opts?.onHistory ? { onHistory: opts.onHistory } : {}),
      seen: new Set(),
    };
    this.subs.set(sub.key, sub);
    for (const r of this.relays) {
      if (r.open) r.req(sub);
      else r.ensure(true);
    }
    return () => {
      if (!this.subs.delete(sub.key)) return;
      for (const r of this.relays) r.unreq(sub);
    };
  }

  status(): RelayStatus[] {
    return this.relays.map((r) => ({ url: r.url, up: r.up }));
  }

  onStatus(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    const g = globalThis as unknown as { removeEventListener?: (type: string, f: () => void) => void };
    if (typeof g.removeEventListener === 'function') safely(() => g.removeEventListener!('online', this.online));
    this.subs.clear();
    for (const r of this.relays) r.shutdown();
    for (const p of [...this.pending.values()]) p.finish();
    this.pending.clear();
    this.changed();
    this.listeners.clear();
  }
}

/**
 * A transport over real Nostr relays (CHAT_RELAYS by default). Sockets open on the first publish or subscribe,
 * reopen after a drop (1, 2, 4, 8, 16, then every 30 s; at once when something new needs them or the device comes
 * back online) while there is a subscription or an unacknowledged event, and resend both when they come back.
 * publish() resolves once every relay answered, or after `publishTimeoutMs` (8 s) with the OKs so far.
 */
export function nostrTransport(urls: readonly string[] = CHAT_RELAYS, opts?: { WebSocket?: WebSocketCtor; publishTimeoutMs?: number }): ChatTransport {
  return new NostrTransportImpl(urls, opts);
}
