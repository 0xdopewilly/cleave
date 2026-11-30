// Cleave: the app's conversation book (ui/src/app/engine/chatbook.ts), run in
// Node against the in-memory relay: unread counts that go by arrival as well as
// by the claimed send time, one subscription per pair, messages removed from the
// relays counted as missing after a reload, and pausing the relays.
// SPDX-License-Identifier: Apache-2.0
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as M from '../cleave.js';
import { chatKeys, sealChat, type ChatKeys, type ChatTransport, type NostrEvent } from '../chat.js';
import { MemoryBus, MemoryTransport } from '../relay.js';
import { ChatBook, memorySeen, storedSeen, type SeenStore } from '../../ui/src/app/engine/chatbook';

let alice: { secretKey: bigint; publicKey: JubjubPoint };
let bob: { secretKey: bigint; publicKey: JubjubPoint };
let carol: { secretKey: bigint; publicKey: JubjubPoint };
/** Bob's keys for his thread with Alice: he writes, Alice's book reads. */
let bobToAlice: ChatKeys;

beforeAll(async () => {
  alice = M.newIdentity();
  bob = M.newIdentity();
  carol = M.newIdentity();
  bobToAlice = await chatKeys(bob.secretKey, alice.publicKey);
});

const until = async (cond: () => boolean, ms = 3000): Promise<void> => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
};

/** A transport that records what it was asked to do. */
function recording(inner: ChatTransport) {
  const subs: string[][] = [];
  let unsubs = 0;
  let closed = 0;
  const t: ChatTransport = {
    publish: (ev) => inner.publish(ev),
    subscribe: (authors, onEvent, opts) => {
      subs.push([...authors]);
      const stop = inner.subscribe(authors, onEvent, opts);
      return () => {
        unsubs++;
        stop();
      };
    },
    status: () => inner.status(),
    onStatus: (cb) => inner.onStatus(cb),
    close: () => {
      closed++;
      inner.close();
    },
  };
  return { t, subs, unsubs: () => unsubs, closed: () => closed };
}

function aliceBook(bus: MemoryBus, seen: SeenStore = memorySeen(), owns = false) {
  const made: ReturnType<typeof recording>[] = [];
  const shared = recording(new MemoryTransport({ bus, latencyMs: 1 }));
  const book = new ChatBook({
    sk: alice.secretKey,
    transport: () => {
      if (!owns) return shared.t;
      const r = recording(new MemoryTransport({ bus, latencyMs: 1 }));
      made.push(r);
      return r.t;
    },
    ownsTransport: owns,
    seen,
    onChange: () => {},
    quietMs: 30,
    maxWaitMs: 2000,
  });
  return { book, shared, made };
}

const bobSays = (text: string, seq: number, at = Date.now()): Promise<NostrEvent> => sealChat(bobToAlice, { seq, at, text });

describe('ChatBook', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('counts a message that arrives late as unread, even with a send time older than what was read', async () => {
    const bus = new MemoryBus();
    const { book, shared } = aliceBook(bus);
    // Bob wrote this a minute ago, but no relay took it then.
    const late = await bobSays('Written a minute ago, sent now', 1, Date.now() - 60_000);
    await shared.t.publish(await bobSays('A newer message', 2));
    book.setPairs(new Map([['bob', bob.publicKey]]));
    await until(() => !book.thread('bob').loading && book.thread('bob').messages.length === 1);
    expect(book.thread('bob').unread).toBe(1);
    // Alice reads it, then writes; her own newer message must not move the read mark past Bob's messages.
    book.markRead('bob');
    await book.send('bob', 'Thanks');
    await until(() => book.thread('bob').messages.every((m) => m.state === 'sent'));
    expect(book.thread('bob').unread).toBe(0);
    // Bob's Retry publishes the old event, unchanged.
    await shared.t.publish(late);
    await until(() => book.thread('bob').messages.length === 3);
    const th = book.thread('bob');
    expect(th.unread).toBe(1);
    expect(th.messages.map((m) => m.text)).toEqual(['Written a minute ago, sent now', 'A newer message', 'Thanks']);
    book.markRead('bob');
    expect(book.thread('bob').unread).toBe(0);
    book.dispose();
  });

  it('marks read up to the newest message from them, not the newest message in the thread', async () => {
    const bus = new MemoryBus();
    const seen = memorySeen();
    const { book, shared } = aliceBook(bus, seen);
    const t0 = Date.now() - 10_000;
    await shared.t.publish(await bobSays('first', 1, t0));
    book.setPairs(new Map([['bob', bob.publicKey]]));
    await until(() => !book.thread('bob').loading && book.thread('bob').messages.length === 1);
    await book.send('bob', 'mine, newer');
    book.markRead('bob');
    const relayPk = bobToAlice.relayPk;
    expect(seen.get(relayPk.slice(0, 16)).at).toBe(t0);
    book.dispose();
  });

  it('reads each pair through its own subscription: a new match adds one and leaves the others alone', async () => {
    const bus = new MemoryBus();
    const { book, shared } = aliceBook(bus);
    book.setPairs(new Map([['bob', bob.publicKey]]));
    await until(() => !book.thread('bob').loading);
    expect(shared.subs).toEqual([[bobToAlice.relayPk]]);
    book.setPairs(
      new Map([
        ['bob', bob.publicKey],
        ['carol', carol.publicKey],
      ]),
    );
    await until(() => !book.thread('carol').loading);
    const withCarol = await chatKeys(alice.secretKey, carol.publicKey);
    expect(shared.subs).toEqual([[bobToAlice.relayPk], [withCarol.relayPk]]);
    expect(shared.unsubs()).toBe(0);
    // A pair that is no longer a match is dropped on its own.
    book.setPairs(new Map([['carol', carol.publicKey]]));
    expect(shared.unsubs()).toBe(1);
    book.dispose();
  });

  it('after a reload, counts a message removed from the relays as missing, and never reuses its number', async () => {
    const bus = new MemoryBus();
    const seen = memorySeen();
    const first = aliceBook(bus, seen);
    const b1 = await bobSays('one', 1, Date.now() - 3000);
    const b2 = await bobSays('two', 2, Date.now() - 2000);
    await first.shared.t.publish(b1);
    await first.shared.t.publish(b2);
    first.book.setPairs(new Map([['bob', bob.publicKey]]));
    await until(() => !first.book.thread('bob').loading && first.book.thread('bob').messages.length === 2);
    const mine1 = await first.book.send('bob', 'a');
    const mine2 = await first.book.send('bob', 'b');
    await until(() => first.book.thread('bob').messages.every((m) => m.state === 'sent'));
    expect(first.book.thread('bob').missing).toBe(0);
    first.book.dispose();
    // Bob replaces his second message and Alice's second one on the relays (both hold the pair's relay key).
    bus.events.delete(b2.id);
    bus.events.delete(mine2!);
    expect(bus.events.has(mine1!)).toBe(true);
    // The next page load on this device.
    const second = aliceBook(bus, seen);
    second.book.setPairs(new Map([['bob', bob.publicKey]]));
    await until(() => !second.book.thread('bob').loading && second.book.thread('bob').messages.length === 2);
    const th = second.book.thread('bob');
    expect(th.missing).toBe(1);
    expect(th.missingMine).toBe(1);
    const id = await second.book.send('bob', 'c');
    expect(second.book.message('bob', id!)?.seq).toBe(3);
    second.book.dispose();
  });

  it('a message no relay accepted is not counted as missing after a reload', async () => {
    const bus = new MemoryBus();
    const seen = memorySeen();
    const inner = new MemoryTransport({ bus, latencyMs: 1 });
    // Every relay refuses or never answers: publish resolves with 0 OKs and nothing is stored.
    const refusing: ChatTransport = {
      publish: async () => 0,
      subscribe: (a, on, o) => inner.subscribe(a, on, o),
      status: () => inner.status(),
      onStatus: (cb) => inner.onStatus(cb),
      close: () => inner.close(),
    };
    const book = new ChatBook({ sk: alice.secretKey, transport: () => refusing, ownsTransport: false, seen, onChange: () => {}, quietMs: 30, maxWaitMs: 2000 });
    book.setPairs(new Map([['bob', bob.publicKey]]));
    await until(() => !book.thread('bob').loading);
    await book.send('bob', 'never left this device');
    await until(() => book.thread('bob').messages[0]?.state === 'failed');
    expect(seen.get(bobToAlice.relayPk.slice(0, 16)).me).toBe(0);
    book.dispose();
    // The next page load: nothing is missing, and the number is used again.
    const second = aliceBook(bus, seen);
    second.book.setPairs(new Map([['bob', bob.publicKey]]));
    await until(() => !second.book.thread('bob').loading);
    expect(second.book.thread('bob').missingMine).toBe(0);
    const id = await second.book.send('bob', 'this one goes');
    expect(second.book.message('bob', id!)?.seq).toBe(1);
    await until(() => second.book.thread('bob').messages.every((m) => m.state === 'sent'));
    expect(seen.get(bobToAlice.relayPk.slice(0, 16)).me).toBe(1);
    second.book.dispose();
  });

  it('pause() closes the relays it owns and resume() reads the threads again', async () => {
    const bus = new MemoryBus();
    const { book, made } = aliceBook(bus, memorySeen(), true);
    await new MemoryTransport({ bus }).publish(await bobSays('hello', 1));
    book.setPairs(new Map([['bob', bob.publicKey]]));
    await until(() => book.thread('bob').messages.length === 1);
    expect(book.net()).toEqual({ up: 1, total: 1 });
    book.pause();
    expect(made[0]!.closed()).toBe(1);
    expect(book.net()).toBeUndefined();
    expect(book.thread('bob').messages).toHaveLength(1);
    await new MemoryTransport({ bus }).publish(await bobSays('while away', 2));
    book.resume();
    await until(() => book.thread('bob').messages.length === 2);
    expect(made).toHaveLength(2);
    book.dispose();
    expect(made[1]!.closed()).toBe(1);
  });

  it('reads the older stored form (a bare time) and writes the new one', () => {
    const store = new Map<string, string>([['k', JSON.stringify({ '0123456789abcdef': 1_700_000_000_000, nothex: 5, fedcba9876543210: [1, 2, 3, 4] })]]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    const s = storedSeen('k');
    expect(s.get('0123456789abcdef')).toEqual({ at: 1_700_000_000_000, rcv: 0, me: 0, them: 0 });
    expect(s.get('fedcba9876543210')).toEqual({ at: 1, rcv: 2, me: 3, them: 4 });
    expect(s.get('nothex')).toEqual({ at: 0, rcv: 0, me: 0, them: 0 });
    s.set('0123456789abcdef', { at: 5, rcv: 6, me: 7, them: 8 });
    expect(JSON.parse(store.get('k')!)).toEqual({ '0123456789abcdef': [5, 6, 7, 8], fedcba9876543210: [1, 2, 3, 4] });
  });
});
