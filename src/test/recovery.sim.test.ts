// Cleave: a seal whose one-time key this device lost. The key used to be random and lived only in the
// browser that sealed: a tab closed while the seal was in flight, another tab overwriting storage, or an
// old backup restored lost it, and with it the pair's match. These tests reproduce the loss and show the
// recovery: derived one-time keys are rebuilt from the member key, and older random ones still get their
// answers so the other side's client records the match.
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { pureCircuits, type CleavePrivateState } from '../../contract/index.js';
import * as M from '../cleave.js';
import { act, assertScalarsHidden, setup, signal, sync, type CleaveSim, type Member } from './harness.js';

/** The device forgets every seal it made (what a lost localStorage write or an old backup does). */
const forget = (who: Member) => {
  who.ps = { ...who.ps, outgoing: [] };
};

/** A seal the way clients made them before one-time keys were derived: a random e, kept only on the device. */
async function legacySignal(sim: CleaveSim, from: Member, to: Member): Promise<bigint> {
  const p = M.prepareSignal(from.ps, sim.ledger(), to.pk);
  const e = M.randomScalar();
  const prepared: CleavePrivateState = {
    ...p,
    call: { ...p.call!, ephemeral: e },
    outgoing: [...from.ps.outgoing, { target: to.pk, ephemeral: e, slot: p.call!.slot }],
  };
  await act(sim, from, prepared, 'signal');
  return e;
}

describe('derived one-time keys', () => {
  it('are deterministic per (key, target), differ otherwise, and are valid nonzero scalars', () => {
    const a = M.newIdentity();
    const b = M.newIdentity();
    const c = M.newIdentity();
    const e = M.derivedEphemeral(a.secretKey, b.publicKey);
    expect(M.derivedEphemeral(a.secretKey, b.publicKey)).toBe(e);
    expect(M.derivedEphemeral(a.secretKey, c.publicKey)).not.toBe(e);
    expect(M.derivedEphemeral(c.secretKey, b.publicKey)).not.toBe(e);
    expect(e > 0n && e < M.JUBJUB_ORDER).toBe(true);
  });

  it('prepareSignal seals with the derived key, which stays off the ledger', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    const p = M.prepareSignal(a.ps, sim.ledger(), b.pk);
    const e = M.derivedEphemeral(a.sk, b.pk);
    expect(p.call!.ephemeral).toBe(e);
    await act(sim, a, p, 'signal');
    expect(M.envelopeOnLedger(sim.ledger(), e, b.pk)).toBe(true);
    // The witness never reaches public state, in either byte order.
    assertScalarsHidden(sim.ledger(), { ephemeral: e, sk: a.sk });
  });
});

describe('a seal whose record this device lost', () => {
  it('without recovery the match never lands (the bug, reproduced with the old random key)', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    await legacySignal(sim, a, b);
    forget(a);
    await signal(sim, b, a);
    // The old client walked only its own records: with none, a owed nothing, and b can't confirm without a's answer.
    expect(a.ps.outgoing).toEqual([]);
    expect(M.pendingActions(sim.ledger(), b.ps)).toEqual([]);
    expect(M.isMatched(sim.ledger(), b.sk, a.pk)).toBe(false);
    // And a can't seal again: the pair nullifier is spent.
    expect(M.alreadySignalled(sim.ledger(), a.sk, b.pk)).toBe(true);
  });

  it('derived key: the record is rebuilt from the key alone and a confirms the match', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b] = [m['a']!, m['b']!];
    await signal(sim, a, b); // e derived; the tab closes before the record is saved
    const kept = a.ps.outgoing[0]!;
    forget(a);
    await signal(sim, b, a); // b's seal answers a's envelope in the same transaction

    const { recovered, lost } = M.recoverOutgoing(sim.ledger(), a.ps);
    expect(lost).toEqual([]);
    expect(recovered).toHaveLength(1);
    expect(M.samePoint(recovered[0]!.target, b.pk)).toBe(true);
    expect(recovered[0]!.ephemeral).toBe(kept.ephemeral);
    expect(recovered[0]!.slot).toBe(kept.slot);

    const todo = M.pendingActions(sim.ledger(), a.ps);
    expect(todo.map((t) => t.kind)).toEqual(['confirm']);
    await sync(sim, a);
    const l = sim.ledger();
    expect(M.isMutual(l, a.sk, b.pk)).toBe(true);
    expect(M.isMutual(l, b.sk, a.pk)).toBe(true);
    expect(l.matchCount).toBe(1n);
  });

  it('derived key, recovered after the other side sealed first too', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    await signal(sim, b, a);
    await signal(sim, a, b); // answers b's envelope in the same transaction
    forget(a);
    forget(b);
    // Both devices lost everything; each rebuilds its record and one confirm lands the match.
    const did = [...(await sync(sim, a)), ...(await sync(sim, b))];
    expect(did).toEqual(['confirm']);
    expect(M.isMutual(sim.ledger(), a.sk, b.pk)).toBe(true);
    expect(M.pendingActions(sim.ledger(), b.ps)).toEqual([]);
  });

  it('old random key: a still answers their envelope, so THEIR client confirms the match', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b] = [m['a']!, m['b']!];
    await legacySignal(sim, a, b);
    forget(a);
    await signal(sim, b, a);

    const { recovered, lost } = M.recoverOutgoing(sim.ledger(), a.ps);
    expect(recovered).toEqual([]);
    expect(lost).toHaveLength(1);
    expect(M.samePoint(lost[0]!.target, b.pk)).toBe(true);

    const todo = M.pendingActions(sim.ledger(), a.ps);
    expect(todo).toHaveLength(1);
    expect(todo[0]).toMatchObject({ kind: 'respond', lost: true, count: 1 });
    // a answers (respond needs no one-time key); never a confirm from this side.
    expect(await sync(sim, a)).toEqual(['respond']);
    expect(M.isMatched(sim.ledger(), a.sk, b.pk)).toBe(false);
    // b's client sees the answer and records the match.
    expect(await sync(sim, b)).toEqual(['confirm']);
    const l = sim.ledger();
    expect(M.isMutual(l, a.sk, b.pk)).toBe(true);
    expect(M.isMutual(l, b.sk, a.pk)).toBe(true);
    // Nothing is left to do on either side.
    expect(M.pendingActions(l, a.ps)).toEqual([]);
    expect(M.pendingActions(l, b.ps)).toEqual([]);
  });

  it('old random key, one-sided: answers go out but no match is ever recorded', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    await legacySignal(sim, a, b);
    forget(a);
    await signal(sim, c, a); // c seals for a; a never sealed for c
    // a owes c's envelope an answer under its seal for b (as any client does), which matches nobody.
    await sync(sim, a);
    await sync(sim, c);
    const l = sim.ledger();
    expect(l.matchCount).toBe(0n);
    expect(M.isMatched(l, a.sk, c.pk)).toBe(false);
    expect(M.isMatched(l, a.sk, b.pk)).toBe(false);
  });

  it('several seals, some on record, one lost: only the missing one is rebuilt, with a spent slot', async () => {
    const { sim, m } = await setup(['a', 'b', 'c', 'd']);
    const [a, b, c, d] = [m['a']!, m['b']!, m['c']!, m['d']!];
    await signal(sim, a, b);
    await signal(sim, a, c);
    await signal(sim, a, d);
    const lostOne = a.ps.outgoing[1]!;
    a.ps = { ...a.ps, outgoing: a.ps.outgoing.filter((o) => o !== lostOne) };
    const { recovered, lost } = M.recoverOutgoing(sim.ledger(), a.ps);
    expect(lost).toEqual([]);
    expect(recovered).toHaveLength(1);
    expect(M.samePoint(recovered[0]!.target, c.pk)).toBe(true);
    expect(recovered[0]!.slot).toBe(lostOne.slot);
  });

  it('nothing missing: no directory scan, no recovery', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    await signal(sim, a, b);
    let scanned = 0;
    const members = new Proxy([b.pk, a.pk], {
      get: (t, k, r) => {
        if (k === Symbol.iterator) scanned++;
        return Reflect.get(t, k, r);
      },
    });
    expect(M.recoverOutgoing(sim.ledger(), a.ps, { members })).toEqual({ recovered: [], lost: [] });
    expect(scanned).toBe(0);
  });

  it('a seal on record that never landed is skipped, so no respond fails for it', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    // a prepared a seal for b and saved it first, but the transaction never landed.
    const p = M.prepareSignal(a.ps, sim.ledger(), b.pk);
    a.ps = { ...a.ps, outgoing: p.outgoing };
    await signal(sim, c, a); // an envelope a could answer, if a had sealed for anyone
    expect(M.pendingActions(sim.ledger(), a.ps)).toEqual([]);
    // Sealing for b again reuses the same derived key, and the record is replaced, not doubled.
    const again = M.prepareSignal(a.ps, sim.ledger(), b.pk);
    expect(again.outgoing).toHaveLength(1);
    expect(again.call!.ephemeral).toBe(p.call!.ephemeral);
    await act(sim, a, again, 'signal');
    expect(M.alreadySignalled(sim.ledger(), a.sk, b.pk)).toBe(true);
  });

  it('engine-style options give the same answer as the ledger defaults', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    await signal(sim, a, b);
    forget(a);
    await signal(sim, b, a);
    const l = sim.ledger();
    const opts: M.RecoverOptions = {
      members: [a.pk, b.pk],
      sealed: (pk) => l.spent.member(pureCircuits.pairNullifier(a.sk, pk)),
      slotsUsed: M.SLOTS - M.slotsLeft(l, a.sk),
    };
    expect(M.pendingActions(l, a.ps, opts)).toEqual(M.pendingActions(l, a.ps));
  });
});
