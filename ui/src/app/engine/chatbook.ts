// Conversations as one member key holds them. A ChatBook derives each matched pair's keys once,
// reads each pair's thread through its own relay subscription (a new match adds one; nothing is
// fetched twice), opens what arrives (anything that doesn't open is dropped without a word), and
// sends with an entry that shows at once as 'sending' and turns 'sent' or 'failed' when the relays
// answer. Both engines use it: Live with the public relays, the Sandbox with an in-tab relay that
// every seat shares.
//
// Nothing here writes a message to storage. Per pair, this device keeps only (SeenStore) when the
// thread was last read (the newest message's time, and the local clock at that moment) and the
// highest message number it has seen from each side, so unread counts survive a reload and a
// message removed from the relays shows as missing instead of vanishing.
// SPDX-License-Identifier: Apache-2.0
//
// No DOM: timers and storage are reached through globalThis, so the tests run it in Node.
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { chatKeys, chatProblems, nextSeq, openChat, orderThread, sealChat, type ChatKeys, type ChatTransport, type NostrEvent } from '../../../../src/chat';
import type { FileRef } from '../../../../src/file-format';
import type { ChatMessage, ChatSummary, ChatThread } from './types';

/** What this device remembers about one thread. */
export interface Seen {
  /** The newest message from them that this device marked read: its claimed send time, ms. */
  at: number;
  /** This device's clock when it last marked the thread read. A message that arrives later is unread, whatever its claimed time. */
  rcv: number;
  /** The highest message number seen from each side. */
  me: number;
  them: number;
}
const NOTHING_SEEN: Seen = Object.freeze({ at: 0, rcv: 0, me: 0, them: 0 });

/** Per pair, keyed by a relay key prefix. */
export interface SeenStore {
  get(key: string): Seen;
  set(key: string, v: Seen): void;
}

/** Read state kept in memory only (the Sandbox, where each seat has its own). */
export function memorySeen(): SeenStore {
  const m = new Map<string, Seen>();
  return { get: (k) => m.get(k) ?? NOTHING_SEEN, set: (k, v) => void m.set(k, { ...v }) };
}

interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}
const storage = (): StorageLike | undefined => (globalThis as { localStorage?: StorageLike }).localStorage;
const safeInt = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

/**
 * Read state in localStorage under `storageKey`, as { [relay key prefix]: [at, rcv, me, them] }. An older entry that
 * is a bare number is that number as `at`. Every access is guarded.
 */
export function storedSeen(storageKey: string): SeenStore {
  let map: Record<string, Seen> = {};
  try {
    const raw = storage()?.getItem(storageKey);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    if (v && typeof v === 'object')
      for (const [k, e] of Object.entries(v as Record<string, unknown>)) {
        if (!/^[0-9a-f]{16}$/.test(k)) continue;
        if (safeInt(e)) map[k] = { ...NOTHING_SEEN, at: e };
        else if (Array.isArray(e) && e.length === 4 && e.every(safeInt)) map[k] = { at: e[0], rcv: e[1], me: e[2], them: e[3] };
      }
  } catch {
    /* storage blocked or the value is malformed: start empty */
  }
  return {
    get: (k) => map[k] ?? NOTHING_SEEN,
    set: (k, s) => {
      map = { ...map, [k]: { ...s } };
      try {
        const out: Record<string, number[]> = {};
        for (const [key, e] of Object.entries(map)) out[key] = [e.at, e.rcv, e.me, e.them];
        storage()?.setItem(storageKey, JSON.stringify(out));
      } catch {
        /* storage blocked: unread counts reset on reload */
      }
    },
  };
}

const seenKey = (relayPk: string) => relayPk.slice(0, 16);
const samePk = (a: JubjubPoint, b: JubjubPoint) => a.x === b.x && a.y === b.y;

const empties = new Map<string, ChatThread>();
/** The conversation with someone who isn't a match: always the same empty object per handle. */
export function emptyThread(handle: string): ChatThread {
  let e = empties.get(handle);
  if (!e) empties.set(handle, (e = Object.freeze({ handle, messages: [], missing: 0, missingMine: 0, unread: 0, loading: false }) as ChatThread));
  return e;
}

type Timer = ReturnType<typeof setTimeout>;

interface Thread {
  handle: string;
  pk: JubjubPoint;
  /** Resolves once the pair's keys are derived (null if that failed). */
  ready: Promise<ChatKeys | null>;
  keys: ChatKeys | null;
  /** Its history has been read (or the wait for it ran out). */
  loaded: boolean;
  msgs: Map<string, ChatMessage>;
  /** Events this device sealed, by id, so one no relay accepted can be sent again unchanged. */
  sent: Map<string, NostrEvent>;
  /** Events already opened or refused: each relay delivers its own copy, and each is decrypted once. */
  tried: Set<string>;
  /** The lowest seq this device may still use, so two quick sends never share one. */
  reserved: number;
  snap: ChatThread | null;
  /** This thread's relay subscription, while there is one. */
  unsub: (() => void) | null;
  /** Relays that finished sending this thread's history. */
  history: Set<string>;
  maxTimer: Timer | undefined;
}

export interface ChatBookOptions {
  /** This member's secret key. */
  sk: bigint;
  /** Makes the transport the first time a subscription needs one. */
  transport: () => ChatTransport;
  /** Whether dispose() closes the transport (false when several books share one). */
  ownsTransport: boolean;
  seen: SeenStore;
  /** Called (batched) whenever a thread, the list or the relay status changes. */
  onChange: () => void;
  /** History counts as read after this long without a new event, once a relay is up... */
  quietMs?: number;
  /** ...or after this long in any case. Sooner when every relay that is up says it has sent everything. */
  maxWaitMs?: number;
}

export class ChatBook {
  private threads = new Map<string, Thread>();
  private transport: ChatTransport | null = null;
  private offStatus: (() => void) | null = null;
  private loadingFor = new Set<Thread>();
  private quietTimer: Timer | undefined;
  private dirty: Timer | undefined;
  private sums: ChatSummary[] | null = null;
  private disposed = false;
  private paused = false;

  constructor(private readonly o: ChatBookOptions) {}

  /** The matched pairs, by handle, in the order the list should show them. Threads of pairs no longer listed are dropped. */
  setPairs(pairs: ReadonlyMap<string, JubjubPoint>): void {
    if (this.disposed) return;
    let changed = false;
    for (const [h, t] of this.threads) {
      const pk = pairs.get(h);
      if (pk && samePk(pk, t.pk)) continue;
      this.drop(t);
      this.threads.delete(h);
      changed = true;
    }
    for (const [h, pk] of pairs) {
      if (this.threads.has(h)) continue;
      const t: Thread = {
        handle: h,
        pk,
        ready: Promise.resolve(null),
        keys: null,
        loaded: false,
        msgs: new Map(),
        sent: new Map(),
        tried: new Set(),
        reserved: 1,
        snap: null,
        unsub: null,
        history: new Set(),
        maxTimer: undefined,
      };
      t.ready = this.derive(t);
      this.threads.set(h, t);
      changed = true;
    }
    if (!changed) {
      // Same pairs; only the order may differ.
      const a = [...this.threads.keys()];
      const b = [...pairs.keys()];
      if (a.every((h, i) => h === b[i])) return;
    }
    this.threads = new Map([...pairs.keys()].map((h) => [h, this.threads.get(h)!]));
    this.sums = null;
    this.touch();
  }

  has(handle: string): boolean {
    return this.threads.has(handle);
  }

  /** The other member's public key, for opening files. */
  pkOf(handle: string): JubjubPoint | undefined {
    return this.threads.get(handle)?.pk;
  }

  message(handle: string, id: string): ChatMessage | undefined {
    return this.threads.get(handle)?.msgs.get(id);
  }

  /** The conversation with `handle`, in reading order. The same object until something in it changes. */
  thread(handle: string): ChatThread {
    const t = this.threads.get(handle);
    if (!t) return emptyThread(handle);
    if (!t.snap) {
      const seen = this.seenOf(t);
      const { messages, missing } = orderThread([...t.msgs.values()], { me: seen.me, them: seen.them });
      let unread = 0;
      let firstUnread: string | undefined;
      for (const m of messages)
        if (m.from === 'them' && (m.at > seen.at || (m.rcvAt ?? 0) > seen.rcv)) {
          unread++;
          firstUnread ??= m.id;
        }
      // Gaps mean something only once the history is in.
      t.snap = {
        handle,
        messages,
        missing: t.loaded ? missing.them : 0,
        missingMine: t.loaded ? missing.me : 0,
        unread,
        ...(firstUnread ? { firstUnread } : {}),
        loading: !t.loaded,
      };
    }
    return t.snap;
  }

  /** One line per match: newest activity first, then the matches with no messages, in match order. */
  summaries(): ChatSummary[] {
    if (!this.sums) {
      const rows = [...this.threads.keys()].map((h, i) => {
        const th = this.thread(h);
        const m = th.messages[th.messages.length - 1];
        const s: ChatSummary = {
          handle: h,
          unread: th.unread,
          ...(m ? { last: { from: m.from, text: m.text.slice(0, 200), at: m.at, hasFile: !!m.file } } : {}),
        };
        return { i, s };
      });
      rows.sort((a, b) => (b.s.last?.at ?? -1) - (a.s.last?.at ?? -1) || a.i - b.i);
      this.sums = rows.map((r) => r.s);
    }
    return this.sums;
  }

  /** Relays up right now, of how many. Undefined until the first subscription opens the transport, and while paused. */
  net(): { up: number; total: number } | undefined {
    const s = this.transport?.status();
    return s ? { up: s.filter((r) => r.up).length, total: s.length } : undefined;
  }

  /**
   * Seals `text` (and a file already sealed and uploaded) as this member's next message to `handle`, shows it as
   * 'sending', and hands it to the relays. Resolves with the message's id once it is in the thread; its state then
   * turns 'sent' or 'failed'. Throws chatProblems' sentences before anything happens if it can't be sent.
   */
  async send(handle: string, text: string, file?: FileRef): Promise<string | undefined> {
    const t = this.threads.get(handle);
    if (!t || this.disposed) throw new Error(`You and @${handle} haven’t matched. Conversations open after a match.`);
    const problems = chatProblems(text, file);
    if (problems.length) throw new Error(problems.join(' '));
    const keys = t.keys ?? (await t.ready);
    if (!keys) throw new Error('This device couldn’t work out the pair key. Reload the page and try again.');
    if (this.disposed || this.threads.get(handle) !== t) throw new Error('The seat changed. Nothing was sent.');
    // Reserved before the first await, so a second send started meanwhile takes the next number. The number kept
    // on this device counts too: if your newest messages were removed from the relays, their numbers aren't reused.
    const seq = Math.max(t.reserved, nextSeq([...t.msgs.values()]), this.seenOf(t).me + 1);
    t.reserved = seq + 1;
    const at = Date.now();
    let ev: NostrEvent;
    try {
      ev = await sealChat(keys, { seq, at, text, ...(file ? { file } : {}) });
    } catch (e) {
      // Give the number back, so the other side never sees a gap for a message that was never sealed.
      if (t.reserved === seq + 1) t.reserved = seq;
      throw e;
    }
    if (this.disposed) return undefined;
    t.sent.set(ev.id, ev);
    t.msgs.set(ev.id, { id: ev.id, from: 'me', seq, at, text: text.trim(), ...(file ? { file } : {}), state: 'sending' });
    // The number is remembered only once a relay has it (publish, or its echo): a message that never left this
    // device must not count as missing after a reload.
    this.changed(t);
    void this.publish(t, ev);
    return ev.id;
  }

  /** Publishes a message no relay accepted again: the same event, so it can't arrive twice. */
  async retry(handle: string, id: string): Promise<void> {
    const t = this.threads.get(handle);
    const ev = t?.sent.get(id);
    const m = t?.msgs.get(id);
    if (!t || !ev || !m || m.state === 'sending') return;
    t.msgs.set(id, { ...m, state: 'sending' });
    this.changed(t);
    await this.publish(t, ev);
  }

  /** Remembers everything from them in the thread as read: the newest send time among their messages, and now. */
  markRead(handle: string): void {
    const t = this.threads.get(handle);
    if (!t?.keys) return;
    const cur = this.seenOf(t);
    let at = cur.at;
    let late = false;
    for (const m of t.msgs.values()) {
      if (m.from !== 'them') continue;
      if (m.at > at) at = m.at;
      if ((m.rcvAt ?? 0) > cur.rcv) late = true;
    }
    if (at === cur.at && !late) return;
    this.o.seen.set(seenKey(t.keys.relayPk), { ...cur, at, rcv: Math.max(Date.now(), cur.rcv) });
    this.changed(t);
  }

  /** Stops reading from the relays (another mode is on screen). Threads stay in memory; resume() reads them again. */
  pause(): void {
    if (this.paused || this.disposed) return;
    this.paused = true;
    for (const t of this.threads.values()) this.unsubscribe(t);
    this.stopQuiet();
    if (this.o.ownsTransport) {
      this.offStatus?.();
      this.offStatus = null;
      this.transport?.close();
      this.transport = null;
    }
    this.touch();
  }

  resume(): void {
    if (!this.paused || this.disposed) return;
    this.paused = false;
    for (const t of this.threads.values()) if (t.keys) this.subscribe(t);
    this.touch();
  }

  dispose(): void {
    if (this.disposed) return;
    for (const t of this.threads.values()) this.drop(t);
    this.disposed = true;
    this.stopQuiet();
    clearTimeout(this.dirty);
    this.offStatus?.();
    if (this.o.ownsTransport) this.transport?.close();
    this.transport = null;
    this.threads.clear();
    this.loadingFor.clear();
  }

  // -- inside

  private seenOf(t: Thread): Seen {
    return t.keys ? this.o.seen.get(seenKey(t.keys.relayPk)) : NOTHING_SEEN;
  }

  /** Keeps the highest message numbers seen, so a message that later vanishes from the relays counts as missing. */
  private raise(t: Thread, top: { me?: number; them?: number }) {
    if (!t.keys) return;
    const cur = this.seenOf(t);
    const me = Math.max(cur.me, top.me ?? 0);
    const them = Math.max(cur.them, top.them ?? 0);
    if (me !== cur.me || them !== cur.them) this.o.seen.set(seenKey(t.keys.relayPk), { ...cur, me, them });
  }

  /**
   * The highest numbers in the thread as it stands. Mine through nextSeq, which ignores numbers the other side planted,
   * over my messages a relay has: one still sending, or that failed, isn't anywhere to go missing from.
   */
  private tops(t: Thread): { me: number; them: number } {
    let them = 0;
    for (const m of t.msgs.values()) if (m.from === 'them' && m.seq > them) them = m.seq;
    return { me: nextSeq([...t.msgs.values()].filter((m) => m.from === 'them' || m.state === 'sent')) - 1, them };
  }

  private drop(t: Thread) {
    this.unsubscribe(t);
    clearTimeout(t.maxTimer);
    this.loadingFor.delete(t);
  }

  private unsubscribe(t: Thread) {
    t.unsub?.();
    t.unsub = null;
  }

  private async derive(t: Thread): Promise<ChatKeys | null> {
    let keys: ChatKeys;
    try {
      keys = await chatKeys(this.o.sk, t.pk);
    } catch (e) {
      console.warn(`[cleave] could not derive the conversation key for @${t.handle}`, e);
      t.loaded = true;
      t.snap = null;
      this.touch();
      return null;
    }
    if (this.disposed || this.threads.get(t.handle) !== t) return keys;
    t.keys = keys;
    t.snap = null;
    this.sums = null;
    this.subscribe(t);
    this.touch();
    return keys;
  }

  private ensureTransport(): ChatTransport {
    if (!this.transport) {
      this.transport = this.o.transport();
      this.offStatus = this.transport.onStatus(() => {
        this.armQuiet();
        this.touch();
      });
    }
    return this.transport;
  }

  /** Asks the relays for one pair's thread. A new match adds a subscription; the others are left alone. */
  private subscribe(t: Thread) {
    if (this.disposed || this.paused || !t.keys || t.unsub) return;
    const tr = this.ensureTransport();
    t.history.clear();
    if (!t.loaded) {
      this.loadingFor.add(t);
      clearTimeout(t.maxTimer);
      t.maxTimer = setTimeout(() => this.finish(t), this.o.maxWaitMs ?? 10_000);
    }
    t.unsub = tr.subscribe([t.keys.relayPk], (ev, live) => void this.receive(t, ev, live === true), {
      onHistory: (url) => {
        t.history.add(url);
        const up = this.transport?.status().filter((r) => r.up) ?? [];
        if (up.length && up.every((r) => t.history.has(r.url))) this.finish(t);
      },
    });
    this.armQuiet();
  }

  /** While history is loading and a relay is up, wait for a quiet spell: no event for quietMs. */
  private armQuiet(restart = false) {
    if (!this.loadingFor.size || !this.transport?.status().some((r) => r.up)) return;
    if (this.quietTimer && !restart) return;
    clearTimeout(this.quietTimer);
    this.quietTimer = setTimeout(() => {
      this.quietTimer = undefined;
      for (const t of [...this.loadingFor]) this.finish(t);
    }, this.o.quietMs ?? 1500);
  }

  private stopQuiet() {
    clearTimeout(this.quietTimer);
    this.quietTimer = undefined;
  }

  /** The thread's history is in (or the wait ran out). */
  private finish(t: Thread) {
    clearTimeout(t.maxTimer);
    t.maxTimer = undefined;
    if (!this.loadingFor.delete(t) && t.loaded) return;
    t.loaded = true;
    if (!this.loadingFor.size) this.stopQuiet();
    this.raise(t, this.tops(t));
    this.changed(t);
  }

  /** `live`: the relay sent it after its stored history, so it reached this device now, whatever its claimed time. */
  private async receive(t: Thread, ev: NostrEvent, live: boolean) {
    if (!t.keys || t.tried.has(ev.id) || this.threads.get(t.handle) !== t) return;
    t.tried.add(ev.id);
    const rcvAt = Date.now();
    this.armQuiet(true);
    const m = await openChat(t.keys, ev);
    if (!m || this.disposed || this.threads.get(t.handle) !== t) return;
    const had = t.msgs.get(m.id);
    if (had) {
      // Our own message, back from a relay: a relay stored it. The count comes with publish()'s answer.
      if (had.state !== 'sent') {
        t.msgs.set(m.id, { ...had, state: 'sent' });
        if (had.from === 'me') this.raise(t, { me: had.seq });
        this.changed(t);
      }
      return;
    }
    t.msgs.set(m.id, {
      id: m.id,
      from: m.from,
      seq: m.seq,
      at: m.at,
      text: m.text,
      ...(m.file ? { file: m.file } : {}),
      state: 'sent',
      ...(live ? { rcvAt } : {}),
    });
    if (t.loaded) this.raise(t, this.tops(t));
    this.changed(t);
  }

  private async publish(t: Thread, ev: NostrEvent) {
    const n = await this.ensureTransport().publish(ev);
    if (this.disposed || this.threads.get(t.handle) !== t) return;
    const m = t.msgs.get(ev.id);
    if (!m) return;
    // A relay may have echoed it back already even if its OK got lost: that counts as sent.
    const state = n > 0 || m.state === 'sent' ? 'sent' : 'failed';
    const acks = Math.max(n, m.acks ?? 0);
    t.msgs.set(ev.id, { ...m, state, ...(acks ? { acks } : {}) });
    // Only now is its number worth remembering: a relay holds it, so if it later vanishes, it is missing.
    if (state === 'sent') this.raise(t, { me: m.seq });
    this.changed(t);
  }

  private changed(t: Thread) {
    t.snap = null;
    this.sums = null;
    this.touch();
  }

  /** Many events arrive at once from several relays: tell the engine once per frame. */
  private touch() {
    if (this.disposed || this.dirty) return;
    this.dirty = setTimeout(() => {
      this.dirty = undefined;
      if (!this.disposed) this.o.onChange();
    }, 16);
  }
}
