// Cleave: simulator tests. They run the compiled contract with compact-runtime
// and need no proof server, node or indexer.
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { emptyPrivateState, pureCircuits } from '../../contract/index.js';
import * as M from '../cleave.js';
import { encodeProfile, profileOf, type Profile } from '../profile.js';
import { pairNotes, sealNote } from '../note.js';
import { MemoryFileHost, openFile, sealFile, toAttachment } from '../file.js';
import { collectPublicBytes, expectRejects, findInPublicState } from './sim.js';
import { hexBytes, pdfBytes, sameBytes } from './file-fixtures.js';
import {
  act,
  adminState,
  allPublicHex,
  assertScalarsHidden,
  inv,
  newMember,
  profileFor,
  setup,
  signal,
  signalState,
  sync,
  viewerGuesses,
  type Member,
} from './harness.js';

describe('membership and admin', () => {
  it('only the admin admits members, and handles are unique', async () => {
    const { sim, m } = await setup(['acme', 'ada']);
    expect(sim.ledger().memberCount).toBe(2n);
    expect(M.directory(sim.ledger()).map((d) => d.handle)).toEqual(expect.arrayContaining(['acme', 'ada']));

    sim.privateState = { ...emptyPrivateState(), adminSecret: crypto.getRandomValues(new Uint8Array(32)) };
    const p = encodeProfile(profileFor('mallory'));
    await expectRejects(() => sim.call('admit', M.handleBytes('mallory'), M.newIdentity().publicKey, p), 'Only the admin');

    sim.privateState = adminState();
    await expectRejects(() => sim.call('admit', M.handleBytes('acme'), M.newIdentity().publicKey, p), 'Handle already taken');
    expect(m['acme']!.pk).toBeDefined();
  });

  it('a non-member cannot signal, nobody can target a non-member, and nobody can signal themselves', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const outsider: Member = newMember('x');
    await expectRejects(() => signal(sim, outsider, m['a']!), 'Not a member');
    await expectRejects(() => act(sim, m['a']!, M.prepareSignal(m['a']!.ps, sim.ledger(), outsider.pk), 'signal'), 'Not a member');
    await expectRejects(() => signal(sim, m['a']!, m['a']!), "can't seal for yourself");
    expect(sim.ledger().signalCount).toBe(0n);
  });
});

describe('one-sided interest stays invisible', () => {
  it('A → B alone: no match, and B learns only that someone signalled, never who', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    await signal(sim, a, b);
    const l = sim.ledger();

    expect(l.signalCount).toBe(1n);
    expect(l.matchCount).toBe(0n);
    expect(M.isMatched(l, a.sk, b.pk)).toBe(false);
    expect(M.isMatched(l, b.sk, a.pk)).toBe(false);

    // B can count admirers. A and C have none.
    expect(M.admirerCount(l, b.sk)).toBe(1);
    expect(M.admirerCount(l, a.sk)).toBe(0);
    expect(M.admirerCount(l, c.sk)).toBe(0);

    // Nothing B can compute singles out A over C.
    const pub = allPublicHex(l);
    for (const candidate of [a, c]) {
      for (const g of viewerGuesses(l, b, candidate)) expect(pub.has(g)).toBe(false);
    }
    // C, a bystander, can't tell either.
    for (const candidate of [a, b]) {
      for (const g of viewerGuesses(l, c, candidate)) expect(pub.has(g)).toBe(false);
    }

    // No secret, no ephemeral, no shared point and no member key outside the directory.
    const s = M.pairSecret(a.sk, b.pk);
    const e = a.ps.outgoing[0]!.ephemeral;
    assertScalarsHidden(signalState(l), {
      'A secret key': a.sk,
      'B secret key': b.sk,
      ephemeral: e,
      'shared point x': s.x,
      'shared point y': s.y,
      'A public key x': a.pk.x,
      'A public key y': a.pk.y,
      'B public key x': b.pk.x,
      'B public key y': b.pk.y,
    });
  });

  it('confirm is refused until the other side answers, and only the author can confirm', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    await signal(sim, a, b);
    await expectRejects(() => act(sim, a, M.prepareConfirm(a.ps, a.ps.outgoing[0]!), 'confirm'), 'Not mutual (yet)');
    // C claims A's signal but doesn't know its ephemeral.
    const forged = { target: b.pk, ephemeral: M.randomScalar(), slot: 0 };
    await expectRejects(() => act(sim, c, M.prepareConfirm(c.ps, forged), 'confirm'), "You haven't sealed for them");
    expect(sim.ledger().matchCount).toBe(0n);
  });
});

describe('mutual interest becomes a match for the pair only', () => {
  it('A → B, then B → A: the match is recorded and only A and B can see it', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    await signal(sim, a, b);
    await signal(sim, b, a); // B's signal also answers A's entry in B's inbox
    expect(M.isMatched(sim.ledger(), b.sk, a.pk)).toBe(false); // not until A's client syncs

    expect(await sync(sim, a)).toEqual(['confirm']);
    const l = sim.ledger();
    expect(l.matchCount).toBe(1n);
    expect(M.isMatched(l, a.sk, b.pk)).toBe(true);
    expect(M.isMatched(l, b.sk, a.pk)).toBe(true);
    expect(await sync(sim, b)).toEqual([]); // nothing left for B to do

    // C sees one match on chain but can't tell whose.
    expect(M.isMatched(l, c.sk, a.pk)).toBe(false);
    expect(M.isMatched(l, c.sk, b.pk)).toBe(false);

    await expectRejects(() => act(sim, a, M.prepareConfirm(a.ps, a.ps.outgoing[0]!), 'confirm'), 'Already matched');
  });

  it('order does not matter: two signals that miss each other still match after a respond', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    // B prepares against the ledger before A's signal lands, so B's signal
    // doesn't answer A's entry, as if both signalled at the same moment.
    const before = sim.ledger();
    const bPrepared = M.prepareSignal(b.ps, before, a.pk);
    await signal(sim, a, b);
    await act(sim, b, bPrepared, 'signal');

    expect(M.canConfirm(sim.ledger(), a.sk, a.ps.outgoing[0]!)).toBe(false);
    expect(M.canConfirm(sim.ledger(), b.sk, b.ps.outgoing[0]!)).toBe(false);

    expect(await sync(sim, a)).toEqual(['respond']); // A answers B's entry
    expect(await sync(sim, b)).toEqual(['confirm']); // B sees the answer and confirms
    const l = sim.ledger();
    expect(M.isMatched(l, a.sk, b.pk)).toBe(true);
    expect(M.isMatched(l, b.sk, a.pk)).toBe(true);
    expect(l.matchCount).toBe(1n);
  });

  it('v2 refuses the v1 forged match: a member cannot post the answer only the target can post', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    // The v1 attack: A seals for B and, in the same transaction, slips in a fake
    // "incoming" point x = (e / skA)·pkB, so that skA·x = e·pkB, which was the
    // whole v1 answer. In v2 the answer also commits to x itself, and x ≠ e·G.
    const prepared = M.prepareSignal(a.ps, sim.ledger(), b.pk);
    const e = prepared.call!.ephemeral;
    const forged = pureCircuits.dh(b.pk, (e * inv(a.sk)) % M.JUBJUB_ORDER);
    const incoming = [forged, ...prepared.call!.incoming.slice(1)];
    await act(sim, a, { ...prepared, call: { ...prepared.call!, incoming } }, 'signal');
    await expectRejects(() => act(sim, a, M.prepareConfirm(a.ps, a.ps.outgoing[0]!), 'confirm'), 'Not mutual (yet)');

    const l = sim.ledger();
    expect(l.matchCount).toBe(0n);
    expect(M.isMatched(l, b.sk, a.pk)).toBe(false);
    expect(M.isMutual(l, b.sk, a.pk)).toBe(false);
  });

  it('v2 refuses the forged answer through respond() too, and respond() from anyone who did not seal', async () => {
    const { sim, m } = await setup(['a', 'c']);
    const [a, c] = [m['a']!, m['c']!];
    await signal(sim, a, c);
    const sig = a.ps.outgoing[0]!;
    const forged = pureCircuits.dh(c.pk, (sig.ephemeral * inv(a.sk)) % M.JUBJUB_ORDER);
    const prepared = M.prepareRespond(a.ps, sim.ledger(), sig);
    await act(sim, a, { ...prepared, call: { ...prepared.call!, incoming: [forged, ...prepared.call!.incoming.slice(1)] } }, 'respond');
    await expectRejects(() => act(sim, a, M.prepareConfirm(a.ps, sig), 'confirm'), 'Not mutual (yet)');
    expect(M.isMatched(sim.ledger(), c.sk, a.pk)).toBe(false);

    // Respond spam from a key that never sealed for C (v1 accepted it).
    const stranger = newMember();
    const spam = { ...stranger.ps, call: { target: c.pk, ephemeral: sig.ephemeral, slot: 1, incoming: M.padIncoming([]) } };
    const before = [...sim.ledger().responses].length;
    await expectRejects(() => act(sim, a, spam, 'respond'), "You haven't sealed for them");
    expect([...sim.ledger().responses].length).toBe(before);
  });

  it('answers to strangers are noise: C → B with B → A does not match anyone', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    await signal(sim, c, b);
    await signal(sim, b, a); // B answers C's entry, but in the A-pair channel
    for (const x of [a, b, c]) expect(await sync(sim, x)).not.toContain('confirm');
    expect(sim.ledger().matchCount).toBe(0n);
  });
});

describe('rate limits and replay', () => {
  it('a member can signal each person only once', async () => {
    const { sim, m } = await setup(['a', 'b']);
    await signal(sim, m['a']!, m['b']!);
    await expectRejects(() => signal(sim, m['a']!, m['b']!), 'already sealed for them');
  });

  it('a member has 8 signal slots, and slots cannot be reused or exceeded', async () => {
    const names = ['a', ...Array.from({ length: 9 }, (_, i) => `t${i}`)];
    const { sim, m } = await setup(names);
    const a = m['a']!;
    for (let i = 0; i < 8; i++) await signal(sim, a, m[`t${i}`]!);
    expect(M.slotsLeft(sim.ledger(), a.sk)).toBe(0);
    expect(() => M.prepareSignal(a.ps, sim.ledger(), m['t8']!.pk)).toThrow('No signal slots left');

    const base = { target: m['t8']!.pk, ephemeral: M.randomScalar(), incoming: M.padIncoming([]) };
    await expectRejects(() => act(sim, a, { ...a.ps, call: { ...base, slot: 0 } }, 'signal'), 'Seal slot already used');
    await expectRejects(() => act(sim, a, { ...a.ps, call: { ...base, slot: 8 } }, 'signal'), 'No seals left');
  });
});

describe('unlinkability', () => {
  it("two signals from the same member share nothing, and each target finds only its own", async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    await signal(sim, a, b);
    await signal(sim, a, c);
    const l = sim.ledger();

    const [sb, sc] = a.ps.outgoing;
    expect(M.samePoint(M.publicKey(sb!.ephemeral), M.publicKey(sc!.ephemeral))).toBe(false);

    // Every value on chain is distinct: no repeated nullifier, tag or ephemeral.
    const values = [
      ...[...l.inbox].flatMap(([k, e]) => [M.toHex(k), M.pointKey(e)]),
      ...[...l.spent].map(M.toHex),
      ...[...l.responses].map(M.toHex),
    ];
    expect(new Set(values).size).toBe(values.length);

    const inB = M.myInbox(l, b.sk);
    const inC = M.myInbox(l, c.sk);
    expect(inB).toHaveLength(1);
    expect(inC).toHaveLength(1);
    expect(M.toHex(inB[0]!.tag)).not.toBe(M.toHex(inC[0]!.tag));
    // Neither target can tell that the other entry is the same sender's.
    expect(M.myInbox(l, b.sk).some((x) => M.toHex(x.tag) === M.toHex(inC[0]!.tag))).toBe(false);
  });
});

describe('profiles', () => {
  it('admit stores the public profile, and only the key owner can rewrite it', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    expect(sim.ledger().version).toBe(2n);
    expect(profileOf(sim.ledger(), a.pk)).toEqual(profileFor('a'));

    const next: Profile = { headline: 'Shipping a ZK payroll', about: 'Looking for a Compact reviewer.', link: 'x.com/a', openTo: ['cofound'] };
    await act(sim, a, a.ps, 'setProfile', encodeProfile(next));
    expect(profileOf(sim.ledger(), a.pk)).toEqual(next);
    // B's own setProfile can only ever write B's slot.
    await act(sim, b, b.ps, 'setProfile', encodeProfile({ ...next, headline: 'not a' }));
    expect(profileOf(sim.ledger(), a.pk)!.headline).toBe('Shipping a ZK payroll');
    expect(profileOf(sim.ledger(), b.pk)!.headline).toBe('not a');
  });
});

describe('sealed notes', () => {
  it('only a matched pair can leave notes, once each, and only the pair can read them', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    const noteA = { text: 'Would love to build the indexer piece with you.', contact: 't.me/a_builds' };
    await signal(sim, a, b);
    // Before a match there is nowhere to put a note.
    await expectRejects(async () => act(sim, a, M.prepareNote(a.ps, b.pk), 'leaveNote', await sealNote(a.sk, b.pk, noteA)), 'Not a match');

    await signal(sim, b, a);
    await sync(sim, a);
    expect(M.isMutual(sim.ledger(), a.sk, b.pk)).toBe(true);

    await act(sim, a, M.prepareNote(a.ps, b.pk), 'leaveNote', await sealNote(a.sk, b.pk, noteA));
    await expectRejects(async () => act(sim, a, M.prepareNote(a.ps, b.pk), 'leaveNote', await sealNote(a.sk, b.pk, noteA)), 'Note already left');

    expect(await pairNotes(sim.ledger(), b.sk, a.pk)).toEqual({ theirs: noteA });
    expect(await pairNotes(sim.ledger(), a.sk, b.pk)).toEqual({ mine: noteA });
    // C, matched with nobody, can't leave a note on their pair, nor find or read theirs.
    await expectRejects(async () => act(sim, c, M.prepareNote(c.ps, a.pk), 'leaveNote', await sealNote(c.sk, a.pk, noteA)), 'Not a match');
    expect(await pairNotes(sim.ledger(), c.sk, a.pk)).toEqual({});
    // The note's text is nowhere in public state.
    const text = new TextEncoder().encode('indexer piece');
    const blobs = collectPublicBytes(sim.ledger().notes).map(({ bytes }) => M.toHex(bytes));
    expect(blobs.some((h) => h.includes(M.toHex(text)))).toBe(false);
  });

  it('a note can carry a sealed file: the counterpart finds it through the note and opens it, nobody else can', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    const outsider = newMember('x');
    const host = new MemoryFileHost();
    await signal(sim, a, b);
    await signal(sim, b, a);
    await sync(sim, a);
    expect(M.isMutual(sim.ledger(), a.sk, b.pk)).toBe(true);

    // After the match, A seals the file for the pair, parks it with the host,
    // and posts a v2 note that carries its ref.
    const bytes = pdfBytes(60_000, 21);
    const cv = toAttachment('Ada Lovelace CV.pdf', bytes);
    const { blob, file } = await sealFile(a.sk, b.pk, cv);
    expect(await host.put(blob)).toBe(file.ref);
    const note = { text: 'My CV, as promised.', contact: 't.me/ada', file };
    await act(sim, a, M.prepareNote(a.ps, b.pk), 'leaveNote', await sealNote(a.sk, b.pk, note));

    // B reads A's note from the ledger, fetches the blob by the ref inside it, and opens it.
    const { theirs } = await pairNotes(sim.ledger(), b.sk, a.pk);
    expect(theirs).toEqual(note);
    const fetched = await host.get(theirs!.file!.ref);
    const opened = await openFile(b.sk, a.pk, a.pk, fetched!, theirs!.file!);
    expect(opened.name).toBe('Ada Lovelace CV.pdf');
    expect(sameBytes(opened.bytes, bytes)).toBe(true);
    expect(await pairNotes(sim.ledger(), a.sk, b.pk)).toEqual({ mine: note });

    // C (a member) and a key nobody admitted find no note, so no ref; even holding the blob, neither can open it.
    for (const x of [c, outsider]) {
      expect(await pairNotes(sim.ledger(), x.sk, a.pk)).toEqual({});
      expect(await pairNotes(sim.ledger(), x.sk, b.pk)).toEqual({});
      await expectRejects(() => openFile(x.sk, a.pk, a.pk, blob, file), 'opened with your key');
      await expectRejects(() => openFile(x.sk, b.pk, a.pk, blob, file), 'opened with your key');
    }
    // Nothing about the file is in public state: not its ref, its name or its bytes.
    const l = sim.ledger();
    expect(findInPublicState(l, hexBytes(file.ref))).toBeNull();
    expect(findInPublicState(l, new TextEncoder().encode('Lovelace'))).toBeNull();
    expect(findInPublicState(l, bytes.slice(0, 16))).toBeNull();
    expect(findInPublicState(l, blob.slice(0, 16))).toBeNull();
  });
});
