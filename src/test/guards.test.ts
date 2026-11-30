// Cleave: the Live engine's concurrency guards (ui/src/app/engine/guards.ts): one sync at a time, and ledger reads
// applied in order so a slow reply can't roll the view back or add feed rows twice.
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { ReadOrder, oneAtATime } from '../../ui/src/app/engine/guards';

const deferred = <T>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};

describe('oneAtATime (sync)', () => {
  it('a second call while a run is in flight joins it: the job runs once', async () => {
    let runs = 0;
    const gate = deferred<string>();
    const busy: boolean[] = [];
    const sync = oneAtATime(
      () => {
        runs++;
        return gate.promise;
      },
      (b) => busy.push(b),
    );
    const a = sync();
    const b = sync();
    expect(b).toBe(a);
    expect(runs).toBe(1);
    expect(busy).toEqual([true]);
    gate.resolve('done');
    expect(await a).toBe('done');
    expect(busy).toEqual([true, false]);
    // Settled: the next call starts a new run.
    const gate2 = deferred<string>();
    const sync2 = oneAtATime(() => {
      runs++;
      return gate2.promise;
    });
    const c = sync2();
    gate2.resolve('again');
    expect(await c).toBe('again');
    expect(runs).toBe(2);
  });

  it('a failed run clears the guard and reports not busy, so the button comes back', async () => {
    const busy: boolean[] = [];
    let n = 0;
    const sync = oneAtATime(
      async () => {
        n++;
        if (n === 1) throw new Error('declined');
        return n;
      },
      (b) => busy.push(b),
    );
    await expect(sync()).rejects.toThrow('declined');
    expect(busy).toEqual([true, false]);
    expect(await sync()).toBe(2);
  });

  it('a job that throws synchronously still settles the guard', async () => {
    const sync = oneAtATime((): Promise<number> => {
      throw new Error('sync throw');
    });
    await expect(sync()).rejects.toThrow('sync throw');
    await expect(sync()).rejects.toThrow('sync throw');
  });
});

describe('ReadOrder (refresh)', () => {
  it('drops a reply that arrives after a newer read was applied', () => {
    const o = new ReadOrder();
    const slow = o.start();
    const fast = o.start();
    expect(o.accept(fast, 100)).toBe(true);
    expect(o.accept(slow, 100)).toBe(false);
  });

  it('applies replies that arrive in order', () => {
    const o = new ReadOrder();
    const a = o.start();
    const b = o.start();
    expect(o.accept(a, 100)).toBe(true);
    expect(o.accept(b, 101)).toBe(true);
  });

  it('drops a newer read whose state is older than the one on screen (a lagging indexer node)', () => {
    const o = new ReadOrder();
    expect(o.accept(o.start(), 120)).toBe(true);
    expect(o.accept(o.start(), 118)).toBe(false);
    // Same height is fine (nothing new), and a read without a height is ordered by ticket only.
    expect(o.accept(o.start(), 120)).toBe(true);
    expect(o.accept(o.start())).toBe(true);
  });
});
