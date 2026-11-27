// Cleave: the "Try to cheat" page, checked against the contract. Each attack on the page is played here through the
// same code the page runs (ui/src/app/engine/cheat-run.ts), and must meet exactly what its card says: the circuit,
// the assert message, an untouched ledger after a refusal. Each cited assert must be at its line of
// contract/cleave.compact. So the page can't drift from the contract without this file failing.
// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ASSERT_PREFIX, ATTACKS, attackById, type Attack, type AttackId, type CheatResult, type CheatStep } from '../../ui/src/app/engine/cheat';
import { runAttack } from '../../ui/src/app/engine/cheat-run';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').split('\n');
const contract = source('contract/cleave.compact');

const refusals = (r: CheatResult) => r.steps.filter((s) => s.result === 'refused');
/** One run per attack, shared by the tests that look at it. */
const runs = new Map<AttackId, Promise<CheatResult>>();
const play = (a: Attack): Promise<CheatResult> => {
  let r = runs.get(a.id);
  if (!r) {
    r = playOnce(a);
    runs.set(a.id, r);
  }
  return r;
};
const playOnce = async (a: Attack) => {
  const seen: CheatStep[] = [];
  const r = await runAttack(a.id, (s) => seen.push(s));
  // The page shows steps as they come: the stream and the final list are the same steps.
  expect(seen).toEqual(r.steps);
  // Every attempt that is not part of the setup either landed honestly or was refused with the runtime's assert.
  for (const s of refusals(r)) {
    expect(s.detail.startsWith(ASSERT_PREFIX)).toBe(true);
    expect(s.unchanged).toBe(true);
  }
  return r;
};

describe('the cards', () => {
  it('there are 8, each with a distinct id, and exactly one is a known limit', () => {
    expect(ATTACKS).toHaveLength(8);
    expect(new Set(ATTACKS.map((a) => a.id)).size).toBe(8);
    expect(ATTACKS.filter((a) => a.limit).map((a) => a.id)).toEqual(['helper-key']);
    expect(ATTACKS.filter((a) => a.expect.outcome === 'works').map((a) => a.id)).toEqual(['helper-key']);
  });

  it('every cited assert is at its line of contract/cleave.compact', () => {
    for (const a of ATTACKS) {
      if (!a.expect.assert) continue;
      expect(a.source.path).toBe('contract/cleave.compact');
      const line = contract[a.source.line! - 1]!;
      expect(line, `${a.id}: line ${a.source.line}`).toContain('assert(');
      expect(line, `${a.id}: line ${a.source.line}`).toContain(`"${a.expect.assert}"`);
      expect(a.source.href.endsWith(`contract/cleave.compact#L${a.source.line}`)).toBe(true);
    }
  });

  it('the other cited lines are what the cards say they are', () => {
    expect(contract[attackById('who-sealed').source.line! - 1]).toContain('inbox.insert(tag, disclose(publicKey(e)))');
    expect(source('src/note.ts')[attackById('read-note').source.line! - 1]).toContain('export async function openNote(');
    expect(readFileSync(new URL('../../THREAT-MODEL.md', import.meta.url), 'utf8')).toContain('### L1. A second key or a helper can test a seal');
  });
});

describe('each attack meets what its card says', () => {
  for (const a of ATTACKS.filter((x) => x.expect.outcome === 'refused')) {
    it(`${a.title}: ${a.expect.circuit} refuses with "${a.expect.assert}", and the ledger is untouched`, async () => {
      const r = await play(a);
      expect(r.outcome).toBe('refused');
      expect(r.circuit).toBe(a.expect.circuit);
      expect(r.message).toBe(`${ASSERT_PREFIX}${a.expect.assert}`);
      expect(r.unchanged).toBe(true);
      expect(r.ms).toBeLessThan(10_000);
    });
  }

  it('forge a one-sided match: the forged seal lands, the confirm does not', async () => {
    const r = await play(attackById('forge-match'));
    expect(r.steps.map((s) => [s.circuit, s.result])).toEqual([
      ['signal', 'landed'],
      ['confirm', 'refused'],
    ]);
  });

  it('seal a ninth half: slot 9 and a reused slot are both refused, each with its own assert', async () => {
    const r = await play(attackById('ninth-half'));
    expect(refusals(r).map((s) => s.detail)).toEqual([`${ASSERT_PREFIX}No seals left`, `${ASSERT_PREFIX}Seal slot already used`]);
  });

  it('stamp for someone else’s match: refused for an outsider, and a member’s stamp is filed under their own key', async () => {
    const r = await play(attackById('stamp-other'));
    expect(refusals(r).map((s) => s.detail)).toEqual([`${ASSERT_PREFIX}Not a match`]);
    const check = r.steps.at(-1)!;
    expect(check.circuit).toBeNull();
    expect(check.result).toBe('nothing');
    expect(check.detail).toBe('Under @bob. Under @alice: nothing.');
  });

  it('find out who sealed for you: a count of 2, and none of the guesses about any member is on the ledger', async () => {
    const r = await play(attackById('who-sealed'));
    expect(r.outcome).toBe('blind');
    expect(r.circuit).toBeNull();
    expect(r.steps.find((s) => s.label.startsWith('Scan'))!.detail).toBe('2 sealed for you.');
    expect(r.message).toMatch(/^A count of 2, and no names: 0 of \d+ are on the ledger\.$/);
    expect(refusals(r)).toEqual([]);
  });

  it('read another pair’s note: the note cannot be found or decrypted with an outsider’s key, and the pair can', async () => {
    const r = await play(attackById('read-note'));
    expect(r.outcome).toBe('unreadable');
    expect(r.circuit).toBeNull();
    expect(r.message.startsWith('OperationError')).toBe(true);
    const [look, steal, control] = r.steps.slice(-3);
    expect([look!.result, steal!.result, control!.result]).toEqual(['nothing', 'failed', 'found']);
    expect(control!.detail).toBe('“Coffee on Thursday?”');
  });

  it('a helper key tests a seal (known limit L1): it finds the seal, and still cannot record a match', async () => {
    const r = await play(attackById('helper-key'));
    expect(r.outcome).toBe('works');
    expect(r.message).toBe('It is on the ledger: @alice sealed for you.');
    const alone = r.steps.find((s) => s.label.startsWith('Alone'))!;
    expect(alone.result).toBe('nothing');
    expect(alone.detail).toMatch(/^0 of \d+ are on the ledger\.$/);
    expect(refusals(r).map((s) => [s.circuit, s.detail])).toEqual([['confirm', `${ASSERT_PREFIX}You haven't sealed for them`]]);
  });

  it('two runs of an attack end the same way, each in a room of its own', async () => {
    const [x, y] = await Promise.all([runAttack('seal-twice'), runAttack('seal-twice')]);
    expect([x.outcome, x.message]).toEqual([y.outcome, y.message]);
    expect(x.steps.map((s) => [s.circuit, s.result, s.detail])).toEqual(y.steps.map((s) => [s.circuit, s.result, s.detail]));
  });
});
