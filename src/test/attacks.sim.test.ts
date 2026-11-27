// Cleave: what the contract refuses. Each test plays a dishonest or careless
// client against the compiled contract and checks the exact refusal and, where
// it matters, that the refused call left the ledger as it was.
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { emptyPrivateState, pureCircuits, witnesses } from '../../contract/index.js';
import * as M from '../cleave.js';
import { encodeProfile, emptyProfile, profileKey, profileOf, type Profile } from '../profile.js';
import { pairNotes, sealNote, type Note } from '../note.js';
import { expectRejects, findInPublicState } from './sim.js';
import {
  act,
  ADMIN_SECRET,
  admit,
  adminState,
  forceMemberCount,
  newMember,
  profileFor,
  publicSnapshot,
  setup,
  signal,
  sync,
  v1Forgery,
  type CleaveSim,
  type Member,
} from './harness.js';

const NOT_SEALED = "You haven't sealed for them";
const note: Note = { text: 'Want to pair on the indexer?', contact: 't.me/someone' };

/** A raw seal call with every input chosen by the caller, as a dishonest client could send it. */
const rawSeal = (who: Member, target: Member, slot: number) => ({
  ...who.ps,
  call: { target: target.pk, ephemeral: M.randomScalar(), slot, incoming: M.padIncoming([]) },
});

const confirm = (sim: CleaveSim, who: Member, sig = who.ps.outgoing[0]!) =>
  act(sim, who, M.prepareConfirm(who.ps, sig), 'confirm');

const leaveNote = async (sim: CleaveSim, from: Member, to: Member) =>
  act(sim, from, M.prepareNote(from.ps, to.pk), 'leaveNote', await sealNote(from.sk, to.pk, note));

/** A seals for B and B seals back; A's client then records the match. */
async function matchPair(sim: CleaveSim, a: Member, b: Member): Promise<void> {
  await signal(sim, a, b);
  await signal(sim, b, a);
  await sync(sim, a);
  expect(M.isMutual(sim.ledger(), a.sk, b.pk)).toBe(true);
}

describe('deploy', () => {
  it('starts as contract version 2 with an empty room, and the admin key does not reveal the admin secret', async () => {
    const { sim } = await setup([]);
    const l = sim.ledger();
    expect(l.version).toBe(2n);
    expect(M.toHex(l.admin)).toBe(M.toHex(pureCircuits.adminKey(ADMIN_SECRET)));
    expect(findInPublicState(l, ADMIN_SECRET)).toBeNull();
    expect([l.memberCount, l.signalCount, l.matchCount]).toEqual([0n, 0n, 0n]);
    for (const set of [l.inbox, l.spent, l.responses, l.matches, l.notes, l.profiles, l.directory]) {
      expect(set.isEmpty()).toBe(true);
    }
  });
});

describe('admit', () => {
  it('refuses a wrong admin secret, and the public admin key used as the secret, without changing anything', async () => {
    const { sim } = await setup(['a']);
    const before = publicSnapshot(sim.ledger());
    const p = encodeProfile(profileFor('mallory'));
    for (const adminSecret of [crypto.getRandomValues(new Uint8Array(32)), sim.ledger().admin]) {
      sim.privateState = { ...emptyPrivateState(), adminSecret };
      await expectRejects(() => sim.call('admit', M.handleBytes('mallory'), newMember().pk, p), 'Only the admin can do this');
    }
    expect(publicSnapshot(sim.ledger())).toEqual(before);
  });

  it('treats a handle with trailing zero bytes as the same handle', async () => {
    const { sim } = await setup(['bob']);
    sim.privateState = adminState();
    const p = encodeProfile(profileFor('bob'));
    for (const h of ['bob', 'bob\0', 'bob\0\0\0']) {
      await expectRejects(() => sim.call('admit', M.handleBytes(h), newMember().pk, p), 'Handle already taken');
    }
    expect(sim.ledger().memberCount).toBe(1n);
  });

  it('admits the 1024th member and refuses the 1025th (the member tree holds 2^10 keys)', async () => {
    const { sim } = await setup(['a']);
    forceMemberCount(sim, 1023n);
    await admit(sim, 'last');
    expect(sim.ledger().memberCount).toBe(1024n);
    await expectRejects(() => admit(sim, 'one-too-many'), 'Directory is full');
    expect(sim.ledger().directory.member(M.handleBytes('one-too-many'))).toBe(false);
  });

  it('a refused join leaves no trace: a key already in the room, the identity point, a taken handle', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const before = publicSnapshot(sim.ledger());
    const root = sim.ledger().members.root();
    const p = encodeProfile(profileFor('again'));
    sim.privateState = adminState();
    await expectRejects(() => sim.call('admit', M.handleBytes('a-again'), m['a']!.pk, p), 'Key already in the room');
    await expectRejects(() => sim.call('admit', M.handleBytes('zero'), M.publicKey(0n), p), 'Not a valid key');
    await expectRejects(() => sim.call('admit', M.handleBytes('b'), newMember().pk, p), 'Handle already taken');
    expect(publicSnapshot(sim.ledger())).toEqual(before);
    expect(sim.ledger().members.root()).toEqual(root);
  });
});

describe('who may seal', () => {
  it('an outsider who copies a member path but puts in their own key is refused in the circuit', async () => {
    const { sim, m, hooks } = await setup(['a', 'b']);
    const x = newMember();
    hooks.memberPath = (ctx, pk) => {
      if (!M.samePoint(pk, x.pk)) return witnesses.memberPath(ctx, pk);
      return [ctx.privateState, { ...ctx.ledger.members.findPathForLeaf(m['a']!.pk)!, leaf: x.pk }];
    };
    await expectRejects(() => signal(sim, x, m['b']!), 'Not a member');
    expect(sim.ledger().signalCount).toBe(0n);
  });

  it("an outsider who shows a real member's path for their own key is refused", async () => {
    const { sim, m, hooks } = await setup(['a', 'b']);
    const x = newMember();
    hooks.memberPath = (ctx) => [ctx.privateState, ctx.ledger.members.findPathForLeaf(m['a']!.pk)!];
    await expectRejects(() => signal(sim, x, m['b']!), 'Path is not for this key');
  });

  it('a member cannot seal for a non-member, even with a forged path for them', async () => {
    const { sim, m, hooks } = await setup(['a', 'b']);
    const x = newMember();
    hooks.memberPath = (ctx, pk) => {
      if (!M.samePoint(pk, x.pk)) return witnesses.memberPath(ctx, pk);
      return [ctx.privateState, { ...ctx.ledger.members.findPathForLeaf(m['b']!.pk)!, leaf: x.pk }];
    };
    await expectRejects(() => signal(sim, m['a']!, x), 'Not a member');
  });

  it('a seal proved against an older member list still lands after someone else joins', async () => {
    const { sim, m, hooks } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    const old = sim.ledger();
    const paths = new Map([a, b].map((x) => [M.pointKey(x.pk), old.members.findPathForLeaf(x.pk)!]));
    await admit(sim, 'late');
    expect(sim.ledger().members.root()).not.toEqual(old.members.root());
    hooks.memberPath = (ctx, pk) => [ctx.privateState, paths.get(M.pointKey(pk))!];
    await signal(sim, a, b);
    expect(M.admirerCount(sim.ledger(), b.sk)).toBe(1);
  });
});

describe('seal limits', () => {
  it('refuses a seal for yourself and leaves no trace', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const before = publicSnapshot(sim.ledger());
    await expectRejects(() => signal(sim, m['a']!, m['a']!), "You can't seal for yourself");
    expect(publicSnapshot(sim.ledger())).toEqual(before);
    expect(M.slotsLeft(sim.ledger(), m['a']!.sk)).toBe(8);
  });

  it('refuses a used slot even for a new target, and leaves no trace', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    await signal(sim, a, b);
    const before = publicSnapshot(sim.ledger());
    await expectRejects(() => act(sim, a, rawSeal(a, c, 0), 'signal'), 'Seal slot already used');
    expect(publicSnapshot(sim.ledger())).toEqual(before);
    expect(M.admirerCount(sim.ledger(), c.sk)).toBe(0);
    expect(M.nextFreeSlot(sim.ledger(), a.sk)).toBe(1);
  });

  it('refuses slots past the 8th (8, 9 and 255)', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    for (const slot of [8, 9, 255]) await expectRejects(() => act(sim, a, rawSeal(a, b, slot), 'signal'), 'No seals left');
    expect(M.slotsLeft(sim.ledger(), a.sk)).toBe(8);
    expect(sim.ledger().signalCount).toBe(0n);
  });

  it('refuses a second seal for the same person on a fresh slot, and the slot is not used up', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    await signal(sim, a, b);
    // The SDK picks slot 1 and a new ephemeral; only the pair nullifier stops it.
    await expectRejects(() => signal(sim, a, b), 'You already sealed for them');
    const l = sim.ledger();
    expect(M.slotsLeft(l, a.sk)).toBe(7);
    expect(M.admirerCount(l, b.sk)).toBe(1);
    expect(l.signalCount).toBe(1n);
  });

  it("refuses an envelope that reuses another seal's ephemeral, so no envelope is posted twice", async () => {
    const { sim, m } = await setup(['a', 'b', 'd']);
    const [a, b, d] = [m['a']!, m['b']!, m['d']!];
    await signal(sim, a, b);
    const prepared = M.prepareSignal(d.ps, sim.ledger(), b.pk);
    const reused = { ...prepared, call: { ...prepared.call!, ephemeral: a.ps.outgoing[0]!.ephemeral } };
    await expectRejects(() => act(sim, d, reused, 'signal'), 'Reused ephemeral');
    expect(M.admirerCount(sim.ledger(), b.sk)).toBe(1);
  });
});

describe('forged answers', () => {
  it('no incoming point the sender can pick in signal() fakes the target answer', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    const prepared = M.prepareSignal(a.ps, sim.ledger(), b.pk);
    const e = prepared.call!.ephemeral;
    // A's own envelope, the v1 forgery, B's key, and the shared point e·pkB.
    const incoming = [M.publicKey(e), v1Forgery(a, b, e), b.pk, pureCircuits.dh(b.pk, e)];
    await act(sim, a, { ...prepared, call: { ...prepared.call!, incoming } }, 'signal');
    expect(sim.ledger().responses.size()).toBe(4n); // the answers land, they just answer nothing
    expect(M.canConfirm(sim.ledger(), a.sk, a.ps.outgoing[0]!)).toBe(false);
    await expectRejects(() => confirm(sim, a), 'Not mutual (yet)');

    // The attempt doesn't get in the way of a real match later.
    await signal(sim, b, a);
    await confirm(sim, a);
    expect(M.isMutual(sim.ledger(), b.sk, a.pk)).toBe(true);
  });

  it('no incoming point the sender can pick in respond() fakes the target answer', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    await signal(sim, a, b);
    const sig = a.ps.outgoing[0]!;
    const prepared = M.prepareRespond(a.ps, sim.ledger(), sig);
    const e = sig.ephemeral;
    const incoming = [M.publicKey(e), v1Forgery(a, b, e), pureCircuits.dh(b.pk, e), b.pk];
    await act(sim, a, { ...prepared, call: { ...prepared.call!, incoming } }, 'respond');
    await expectRejects(() => confirm(sim, a), 'Not mutual (yet)');
    expect(M.isMatched(sim.ledger(), b.sk, a.pk)).toBe(false);
    expect(sim.ledger().matchCount).toBe(0n);
  });

  it('the target cannot answer without sealing back, so it cannot accept for free', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    await signal(sim, a, b);
    // B finds an envelope in their inbox, guesses it is A's and answers it without sealing.
    const [entry] = M.myInbox(sim.ledger(), b.sk);
    const answerOnly = {
      ...b.ps,
      call: { target: a.pk, ephemeral: M.randomScalar(), slot: 0, incoming: M.padIncoming([entry!.ephemeral]) },
    };
    await expectRejects(() => act(sim, b, answerOnly, 'respond'), NOT_SEALED);
    await expectRejects(() => confirm(sim, a), 'Not mutual (yet)');
    expect(sim.ledger().responses.size()).toBe(4n); // only A's own padding from the seal
  });
});

describe('confirm', () => {
  it("refuses a confirm on an envelope that isn't the caller's envelope for that target", async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    await signal(sim, a, b);
    await signal(sim, a, c);
    const [toB, toC] = a.ps.outgoing;
    await expectRejects(() => confirm(sim, a, { ...toB!, ephemeral: toC!.ephemeral }), 'No such seal');
    await expectRejects(() => confirm(sim, a, { ...toB!, ephemeral: M.randomScalar() }), 'No such seal');
  });

  it("the target cannot confirm the sender's seal, even knowing its ephemeral", async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    await signal(sim, a, b);
    const leaked = { ...a.ps.outgoing[0]!, target: a.pk };
    await expectRejects(() => confirm(sim, b, leaked), NOT_SEALED);
  });

  it('a key from outside the room can neither confirm nor respond', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    await signal(sim, a, b);
    const x = newMember();
    const sig = { target: b.pk, ephemeral: a.ps.outgoing[0]!.ephemeral, slot: 0 };
    await expectRejects(() => confirm(sim, x, sig), NOT_SEALED);
    await expectRejects(() => act(sim, x, M.prepareRespond(x.ps, sim.ledger(), sig), 'respond'), NOT_SEALED);
  });

  it('either side can record the match, but only once', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    await signal(sim, a, b);
    await signal(sim, b, a); // answers A's envelope
    await act(sim, a, M.prepareRespond(a.ps, sim.ledger(), a.ps.outgoing[0]!), 'respond'); // answers B's
    expect(M.canConfirm(sim.ledger(), a.sk, a.ps.outgoing[0]!)).toBe(true);
    expect(M.canConfirm(sim.ledger(), b.sk, b.ps.outgoing[0]!)).toBe(true);
    await confirm(sim, a);
    expect(M.canConfirm(sim.ledger(), b.sk, b.ps.outgoing[0]!)).toBe(false);
    await expectRejects(() => confirm(sim, b), 'Already matched');
    await expectRejects(() => confirm(sim, a), 'Already matched');
    expect(sim.ledger().matchCount).toBe(1n);
  });
});

describe('notes', () => {
  it('refuses notes outside a match: wrong partner, one-sided sealer, outsider', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    await matchPair(sim, a, b);
    await expectRejects(() => leaveNote(sim, a, c), 'Not a match'); // A matched B, not C
    await signal(sim, c, a);
    await expectRejects(() => leaveNote(sim, c, a), 'Not a match'); // C sealed for A, A did not seal back
    await expectRejects(() => leaveNote(sim, newMember(), a), 'Not a match');
    expect(sim.ledger().notes.isEmpty()).toBe(true);
  });

  it('each side leaves one note, stored apart, and each reads the other', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    await matchPair(sim, a, b);
    const noteA: Note = { text: 'Coffee on Thursday?', contact: 'a@example.com' };
    const noteB: Note = { text: 'Yes. Bring the deck.', contact: 't.me/b' };
    await act(sim, a, M.prepareNote(a.ps, b.pk), 'leaveNote', await sealNote(a.sk, b.pk, noteA));
    await act(sim, b, M.prepareNote(b.ps, a.pk), 'leaveNote', await sealNote(b.sk, a.pk, noteB));
    await expectRejects(() => leaveNote(sim, b, a), 'Note already left');
    const l = sim.ledger();
    expect(l.notes.size()).toBe(2n);
    expect(await pairNotes(l, a.sk, b.pk)).toEqual({ mine: noteA, theirs: noteB });
    expect(await pairNotes(l, b.sk, a.pk)).toEqual({ mine: noteB, theirs: noteA });
  });
});

describe('profiles', () => {
  const next: Profile = { headline: 'Hiring a Compact engineer', about: '', link: 'acme.example', openTo: ['hire'] };
  const profiles = (sim: CleaveSim) =>
    new Map([...sim.ledger().profiles].map(([k, v]) => [M.toHex(k), v.map(M.toHex).join('')]));

  it("setProfile changes the caller's entry and nothing else", async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const before = profiles(sim);
    const root = sim.ledger().members.root();
    await act(sim, m['b']!, m['b']!.ps, 'setProfile', encodeProfile(next));
    const after = profiles(sim);
    const changed = [...after.keys()].filter((k) => after.get(k) !== before.get(k));
    expect(changed).toEqual([M.toHex(profileKey(m['b']!.pk))]);
    expect(after.size).toBe(before.size);
    expect(sim.ledger().members.root()).toEqual(root);
    expect(profileOf(sim.ledger(), m['b']!.pk)).toEqual(next);
  });

  it('setProfile from a key outside the room is refused and leaves no trace', async () => {
    const { sim } = await setup(['a']);
    const before = publicSnapshot(sim.ledger());
    const x = newMember();
    await expectRejects(() => act(sim, x, x.ps, 'setProfile', encodeProfile(next)), 'Join the room first');
    expect(publicSnapshot(sim.ledger())).toEqual(before);
    expect(profileOf(sim.ledger(), x.pk)).toBeUndefined();
  });

  it('a member can store any bytes as a profile, and reading them back never throws', async () => {
    const { sim, m } = await setup(['a']);
    const a = m['a']!;
    const garbage = Array.from({ length: 8 }, () => crypto.getRandomValues(new Uint8Array(32)));
    garbage[0]![0] = 1; // claims the current layout, with random lengths and bytes
    await act(sim, a, a.ps, 'setProfile', garbage);
    expect(() => profileOf(sim.ledger(), a.pk)).not.toThrow();
    garbage[0]![0] = 9; // an unknown layout reads as an empty profile
    await act(sim, a, a.ps, 'setProfile', garbage);
    expect(profileOf(sim.ledger(), a.pk)).toEqual(emptyProfile());
  });
});
