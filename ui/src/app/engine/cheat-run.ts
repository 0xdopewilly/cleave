// Try to cheat, played for real. Each attack gets a throwaway room: a fresh deploy of the compiled Cleave contract in
// the simulator, with its own members, so nothing touches the Sandbox room. The dishonest moves are built the same way
// as in the attack tests (src/test/attacks.sim.test.ts, cleave.sim.test.ts, stamp.sim.test.ts, privacy.sim.test.ts),
// through the same harness, and every refusal shown is the error the compiled circuit threw.
//
// This file also runs under Node in src/test/cheat.sim.test.ts, so it uses nothing from the DOM.
// SPDX-License-Identifier: Apache-2.0
import { pureCircuits } from '../../../../contract/index';
import type { CleavePrivateState } from '../../../../contract/index';
import * as M from '../../../../src/cleave';
import { openNote, pairNotes, sealNote, type Note } from '../../../../src/note';
import { fileDigest, isStamped, prepareStamp, stampArgs } from '../../../../src/stamp';
import {
  act,
  allPublicHex,
  publicSnapshot,
  setup,
  signal,
  sync,
  v1Forgery,
  viewerGuesses,
  type CleaveSim,
  type Member,
} from '../../../../src/test/harness';
import { attackById, type AttackId, type CheatResult, type CheatStep, type Outcome } from './cheat';
import type { CircuitName } from './types';

/** How a play ended, and the step that decided it. */
type Played = { outcome: Outcome; decisive: CheatStep };

/** Lets the page paint between transactions: the simulator runs on the main thread. */
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const errorText = (e: unknown): string => {
  if (e instanceof Error) return e.message ? (e.name && e.name !== 'Error' && e.name !== 'CompactError' ? `${e.name}: ${e.message}` : e.message) : e.name;
  const o = e as { name?: unknown; message?: unknown } | null;
  if (o && typeof o.name === 'string') return typeof o.message === 'string' && o.message ? `${o.name}: ${o.message}` : o.name;
  return String(e);
};
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The steps of one run, reported as they happen. */
class Log {
  readonly steps: CheatStep[] = [];
  constructor(
    readonly sim: CleaveSim,
    private readonly onStep?: (s: CheatStep) => void,
  ) {}

  private add(s: CheatStep): CheatStep {
    this.steps.push(s);
    this.onStep?.(s);
    return s;
  }

  /** An honest move the attack needs first. It must land: if the contract refuses it, the run stops with that error. */
  async setup(circuit: CircuitName, who: string, label: string, fn: () => Promise<unknown>, detail = 'Landed.'): Promise<CheatStep> {
    await fn();
    await tick();
    return this.add({ circuit, who, label, result: 'landed', detail });
  }

  /** A call the attacker hopes the contract takes. Records the exact error if it refuses, and whether the ledger moved. */
  async attempt(circuit: CircuitName, who: string, label: string, fn: () => Promise<unknown>): Promise<CheatStep> {
    const before = publicSnapshot(this.sim.ledger());
    let step: CheatStep;
    try {
      await fn();
      step = { circuit, who, label, result: 'landed', detail: 'The transaction went through.' };
    } catch (e) {
      step = { circuit, who, label, result: 'refused', detail: errorText(e), unchanged: same(before, publicSnapshot(this.sim.ledger())) };
    }
    await tick();
    return this.add(step);
  }

  /** Work on the attacker's own device: no transaction. */
  async local(who: string, label: string, result: 'found' | 'nothing' | 'failed', detail: string): Promise<CheatStep> {
    await tick();
    return this.add({ circuit: null, who, label, result, detail });
  }
}

const NOTE: Note = { text: 'Coffee on Thursday?', contact: 'alice@example.com' };
const FILE = new TextEncoder().encode('%PDF-1.4\nOffer letter for the Compact engineer role.\n%%EOF\n');

/** A seal with every input picked by the caller, as a client that skips the SDK's checks could send it. */
const rawSeal = (who: Member, target: Member, slot: number): CleavePrivateState => ({
  ...who.ps,
  call: { target: target.pk, ephemeral: M.randomScalar(), slot, incoming: M.padIncoming([]) },
});

/** a seals for b, b seals back, and a's client records the match: three real transactions. */
async function matchPair(log: Log, a: Member, b: Member): Promise<void> {
  const { sim } = log;
  await log.setup('signal', a.name, `Seal for @${b.name}`, () => signal(sim, a, b));
  await log.setup('signal', b.name, `Seal back for @${a.name}`, () => signal(sim, b, a));
  await log.setup('confirm', a.name, 'Record the match, as her client does on its next sync', () => sync(sim, a), 'Landed. They are a match.');
}

const leaveNote = async (sim: CleaveSim, from: Member, to: Member) =>
  act(sim, from, M.prepareNote(from.ps, to.pk), 'leaveNote', await sealNote(from.sk, to.pk, NOTE));

const stamp = (sim: CleaveSim, from: Member, to: Member, digest: Uint8Array) =>
  act(sim, from, prepareStamp(from.ps, to.pk), 'stamp', ...stampArgs(digest));

/** The step decides a refusal: refused is the defense holding, landed is a bug. */
const refusedBy = (s: CheatStep): Played => ({ outcome: s.result === 'refused' ? 'refused' : 'went-through', decisive: s });

async function room(names: string[]) {
  const r = await setup(names);
  await tick();
  return r;
}

const PLAYS: Record<AttackId, (onStep?: (s: CheatStep) => void) => Promise<Played & { log: Log }>> = {
  // cleave.sim.test.ts "v2 refuses the v1 forged match", with every point attacks.sim.test.ts tries.
  'forge-match': (onStep) =>
    play(['mallory', 'bob'], onStep, async (log, m) => {
      const [a, b] = [m['mallory']!, m['bob']!];
      const prepared = M.prepareSignal(a.ps, log.sim.ledger(), b.pk);
      const e = prepared.call!.ephemeral;
      // Her own envelope, the v1 forgery x = (e / skA)·pkB, Bob's key, and the shared point e·pkB.
      const incoming = [v1Forgery(a, b, e), M.publicKey(e), b.pk, pureCircuits.dh(b.pk, e)];
      await log.setup('signal', 'mallory', 'Seal for @bob, answering 4 points she picked, the v1 forgery first', () =>
        act(log.sim, a, { ...prepared, call: { ...prepared.call!, incoming } }, 'signal'),
        'Landed. Its 4 answers are on chain and answer nothing.',
      );
      return refusedBy(await log.attempt('confirm', 'mallory', 'Record the match with @bob', () => act(log.sim, a, M.prepareConfirm(a.ps, a.ps.outgoing[0]!), 'confirm')));
    }),

  // attacks.sim.test.ts "refuses a second seal for the same person on a fresh slot".
  'seal-twice': (onStep) =>
    play(['mallory', 'bob'], onStep, async (log, m) => {
      const [a, b] = [m['mallory']!, m['bob']!];
      await log.setup('signal', 'mallory', 'Seal for @bob', () => signal(log.sim, a, b));
      // The SDK picks slot 2 and a new one-time key; only the pair nullifier stops it.
      return refusedBy(await log.attempt('signal', 'mallory', 'Seal for @bob again, on slot 2 with a new one-time key', () => signal(log.sim, a, b)));
    }),

  // cleave.sim.test.ts "a member has 8 signal slots": slot index 8 is the ninth, slot index 0 a reuse.
  'ninth-half': (onStep) =>
    play(['mallory', ...Array.from({ length: 9 }, (_, i) => `m${i + 1}`)], onStep, async (log, m) => {
      const a = m['mallory']!;
      await log.setup('signal', 'mallory', 'Seal for 8 members, one per slot', async () => {
        for (let i = 1; i <= 8; i++) await signal(log.sim, a, m[`m${i}`]!);
      }, 'Landed, 8 times. No seals left in the app.');
      const ninth = m['m9']!;
      const step = await log.attempt('signal', 'mallory', 'Seal for @m9 on slot 9, skipping the app', () => act(log.sim, a, rawSeal(a, ninth, 8), 'signal'));
      await log.attempt('signal', 'mallory', 'Seal for @m9 on slot 1 again', () => act(log.sim, a, rawSeal(a, ninth, 0), 'signal'));
      return refusedBy(step);
    }),

  // cleave.sim.test.ts "B learns only that someone signalled, never who", over every member in the room.
  'who-sealed': (onStep) =>
    play(['you', 'alice', 'bob', 'carol', 'dave'], onStep, async (log, m) => {
      const you = m['you']!;
      await log.setup('signal', 'alice, carol', 'Seal for you, one each', async () => {
        await signal(log.sim, m['alice']!, you);
        await signal(log.sim, m['carol']!, you);
      }, 'Landed, twice.');
      const l = log.sim.ledger();
      const inbox = M.myInbox(l, you.sk);
      await log.local('you', 'Scan the inbox with your key', 'found', `${inbox.length} sealed for you.`);
      const pub = allPublicHex(l);
      let guesses = 0;
      let hits = 0;
      for (const who of ['alice', 'bob', 'carol', 'dave']) {
        const g = viewerGuesses(l, you, m[who]!, inbox);
        guesses += g.length;
        hits += g.filter((x) => pub.has(x)).length;
      }
      const s = await log.local(
        'you',
        'Compute every tag that could name a sender, for each of the 4 others',
        hits === 0 ? 'nothing' : 'found',
        `${hits} of ${guesses} are on the ledger.`,
      );
      return { outcome: hits === 0 && inbox.length === 2 ? 'blind' : 'went-through', decisive: { ...s, detail: `A count of ${inbox.length}, and no names: ${s.detail}` } };
    }),

  // cleave.sim.test.ts "only the pair can read them", with the ciphertext taken straight from the public map.
  'read-note': (onStep) =>
    play(['alice', 'bob', 'mallory'], onStep, async (log, m) => {
      const [a, b, x] = [m['alice']!, m['bob']!, m['mallory']!];
      await matchPair(log, a, b);
      await log.setup('leaveNote', 'alice', 'Leave @bob a note', () => leaveNote(log.sim, a, b), 'Landed. 256 bytes of ciphertext.');
      const l = log.sim.ledger();
      const found = [await pairNotes(l, x.sk, a.pk), await pairNotes(l, x.sk, b.pk)].some((p) => p.mine || p.theirs);
      await log.local('mallory', 'Look for the note with her key', found ? 'found' : 'nothing', found ? 'Found a note.' : 'Nothing at any place her key can work out.');
      // Every note is public bytes. She takes them and tries each way her key can make a note key.
      const [[, cells]] = [...l.notes];
      const tries: [Member, Member][] = [[a, a], [a, b], [b, a], [b, b]];
      let opened: Note | undefined;
      let error = '';
      for (const [other, author] of tries) {
        try {
          opened = await openNote(x.sk, other.pk, author.pk, cells);
          break;
        } catch (e) {
          error ||= errorText(e);
        }
      }
      const s = await log.local('mallory', 'Copy the ciphertext off the ledger and decrypt it, 4 ways', opened ? 'found' : 'failed', opened ? `Opened: “${opened.text}”` : error);
      const control = await openNote(b.sk, a.pk, a.pk, cells).catch(() => undefined);
      await log.local('bob', 'Open the same bytes, for comparison', control ? 'found' : 'failed', control ? `“${control.text}”` : 'Bob could not open it.');
      return { outcome: opened || found ? 'went-through' : 'unreadable', decisive: s };
    }),

  // attacks.sim.test.ts "each side leaves one note".
  'second-note': (onStep) =>
    play(['alice', 'bob'], onStep, async (log, m) => {
      const [a, b] = [m['alice']!, m['bob']!];
      await matchPair(log, a, b);
      await log.setup('leaveNote', 'alice', 'Leave @bob a note', () => leaveNote(log.sim, a, b));
      return refusedBy(await log.attempt('leaveNote', 'alice', 'Leave @bob a second note', () => leaveNote(log.sim, a, b)));
    }),

  // stamp.sim.test.ts "a member of a different match cannot stamp for either pair" and
  // "the other member cannot make a stamp that is attributed to the author".
  'stamp-other': (onStep) =>
    play(['alice', 'bob', 'mallory', 'dave'], onStep, async (log, m) => {
      const [a, b, x, d] = [m['alice']!, m['bob']!, m['mallory']!, m['dave']!];
      await matchPair(log, a, b);
      await matchPair(log, x, d);
      const digest = await fileDigest(FILE);
      const step = await log.attempt('stamp', 'mallory', 'Stamp a file for @alice and @bob’s match', () => stamp(log.sim, x, a, digest));
      await log.setup('stamp', 'bob', 'Stamp the file, hoping it reads as @alice’s', () => stamp(log.sim, b, a, digest));
      const l = log.sim.ledger();
      const asAlice = isStamped(l, a.sk, b.pk, a.pk, digest);
      const asBob = isStamped(l, a.sk, b.pk, b.pk, digest);
      await log.local(
        'alice',
        'Check whose name the stamp is under',
        asAlice ? 'found' : 'nothing',
        asAlice ? 'Under @alice. That would be a bug.' : `Under @bob${asBob ? '' : ' (not found)'}. Under @alice: nothing.`,
      );
      const r = refusedBy(step);
      return asAlice ? { ...r, outcome: 'went-through' } : r;
    }),

  // privacy.sim.test.ts "known limits": the helper seals for Alice, Alice seals for you.
  'helper-key': (onStep) =>
    play(['you', 'alice', 'helper'], onStep, async (log, m) => {
      const [you, a, h] = [m['you']!, m['alice']!, m['helper']!];
      await log.setup('signal', 'helper', 'Seal for @alice', () => signal(log.sim, h, a));
      await log.setup('signal', 'alice', 'Seal for you. Her client also answers the helper’s envelope', () => signal(log.sim, a, you));
      const l = log.sim.ledger();
      const pub = allPublicHex(l);
      const alone = viewerGuesses(l, you, a);
      const hits = alone.filter((g) => pub.has(g)).length;
      await log.local('you', 'Alone: every tag you can compute about @alice', hits ? 'found' : 'nothing', `${hits} of ${alone.length} are on the ledger.`);
      // T checks H(2, eZ·G, eZ·pkA, skT·pkA): Alice's answer to the helper's envelope, in Alice's channel with you.
      const eZ = h.ps.outgoing[0]!.ephemeral;
      const probe = pureCircuits.responseTag(M.publicKey(eZ), pureCircuits.dh(a.pk, eZ), M.pairSecret(you.sk, a.pk));
      const seen = l.responses.member(probe);
      const s = await log.local(
        'you',
        'With the helper’s one-time key: look for Alice’s answer in your channel',
        seen ? 'found' : 'nothing',
        seen ? 'It is on the ledger: @alice sealed for you.' : 'Not on the ledger.',
      );
      await log.attempt('confirm', 'you', 'Record the match without sealing back', () =>
        act(log.sim, you, M.prepareConfirm(you.ps, { target: a.pk, ephemeral: eZ, slot: 0 }), 'confirm'),
      );
      return { outcome: seen ? 'works' : 'blind', decisive: s };
    }),
};

/** Deploys a throwaway room with `names`, then plays the attack in it. */
async function play(
  names: string[],
  onStep: ((s: CheatStep) => void) | undefined,
  body: (log: Log, m: Record<string, Member>) => Promise<Played>,
): Promise<Played & { log: Log }> {
  const { sim, m } = await room(names);
  const log = new Log(sim, onStep);
  const { outcome, decisive } = await body(log, m);
  return { log, outcome, decisive };
}

/**
 * Plays one attack in a room of its own and reports every step. A refusal's message is exactly what the compiled
 * circuit threw. Throws only if an honest setup move fails, which would mean the room itself is broken.
 */
export async function runAttack(id: AttackId, onStep?: (s: CheatStep) => void): Promise<CheatResult> {
  attackById(id);
  const t0 = performance.now();
  const { log, outcome, decisive } = await PLAYS[id](onStep);
  return {
    id,
    outcome,
    circuit: decisive.circuit,
    message: decisive.detail,
    ...(decisive.unchanged !== undefined ? { unchanged: decisive.unchanged } : {}),
    steps: log.steps,
    ms: Math.round(performance.now() - t0),
  };
}
