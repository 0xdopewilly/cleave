// Cleave: reading the Preview indexer's answers (ui/src/app/indexer.ts) and dating a stamp from them. A failed read
// must never pass for "not there yet": firstBlockWith would settle on a later block and save a wrong date.
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { firstBlockWith, type NotesView } from '../stamp.js';
import { graphqlData, parseActions, stateAtHeight } from '../../ui/src/app/indexer';

describe('indexer answers', () => {
  it('graphqlData throws on GraphQL errors, which come with HTTP 200', () => {
    expect(() => graphqlData({ data: null, errors: [{ message: 'Unknown field "statex"' }] })).toThrow(/Unknown field/);
    expect(() => graphqlData({ data: { contract: null }, errors: [{ message: 'partial' }] })).toThrow(/partial/);
    expect(() => graphqlData({})).toThrow(/no data/);
    expect(graphqlData<{ x: number }>({ data: { x: 1 } })).toEqual({ x: 1 });
  });

  it('stateAtHeight: null only for an explicit contract: null, a throw for anything else that is not a state', () => {
    expect(stateAtHeight({ data: { contract: null } })).toBeNull();
    expect(stateAtHeight({ data: { contract: { state: 'ab12' } } })).toBe('ab12');
    expect(() => stateAtHeight({ data: null, errors: [{ message: 'timeout' }] })).toThrow(/timeout/);
    expect(() => stateAtHeight({ data: {} })).toThrow(/malformed/);
    expect(() => stateAtHeight({ data: { contract: {} } })).toThrow(/malformed/);
    expect(() => stateAtHeight({ data: { contract: { state: 'xyz' } } })).toThrow(/malformed/);
  });

  it('parseActions keeps calls, deploys and updates, newest first, and skips malformed rows', () => {
    const raw = [
      { __typename: 'ContractCall', entryPoint: 'signal', transaction: { hash: 'aa', block: { height: 10, timestamp: 1000 } } },
      { __typename: 'ContractUpdate', transaction: { hash: 'bb', block: { height: 9, timestamp: 900 } } },
      { __typename: 'ContractCall', entryPoint: 'stamp', transaction: { hash: 'cc', block: { height: 'x' } } },
      { __typename: 'Mystery', transaction: { hash: 'dd', block: { height: 8 } } },
      null,
    ];
    expect(parseActions(raw)).toEqual([
      { kind: 'call', entryPoint: 'signal', block: 10, at: 1000, tx: 'aa' },
      { kind: 'update', block: 9, at: 900, tx: 'bb' },
    ]);
    expect(parseActions(undefined)).toEqual([]);
  });
});

describe('dating a stamp', () => {
  const idx = new Uint8Array(32).fill(7);
  const landed = 1_234;
  const view = (has: boolean): NotesView => ({ notes: { member: () => has, [Symbol.iterator]: () => [][Symbol.iterator]() } }) as unknown as NotesView;

  it('a read that fails mid-search rejects the search instead of saving a later block', async () => {
    let calls = 0;
    const readAt = async (h: number) => {
      calls++;
      // The indexer errors once, on a height where the stamp is already there.
      if (calls === 3) throw new Error('indexer error: timeout');
      return view(h >= landed);
    };
    await expect(firstBlockWith(readAt, idx, 1_000, 2_000)).rejects.toThrow(/timeout/);
  });

  it('with a reader built on stateAtHeight, a GraphQL error is a failure, and contract: null is "before the deploy"', async () => {
    const answers = (h: number): unknown =>
      h < 1_100 ? { data: { contract: null } } : h === 1_500 ? { data: null, errors: [{ message: 'busy' }] } : { data: { contract: { state: h >= landed ? '01' : '00' } } };
    const readAt = async (h: number) => {
      const hex = stateAtHeight(answers(h));
      return hex === null ? null : view(hex === '01');
    };
    await expect(firstBlockWith(readAt, idx, 1_000, 2_000)).rejects.toThrow(/busy/);
    // Without the failing height, the search lands on the right block, through the null heights before the deploy.
    const clean = async (h: number) => {
      const hex = stateAtHeight(h === 1_500 ? { data: { contract: { state: '01' } } } : answers(h));
      return hex === null ? null : view(hex === '01');
    };
    expect(await firstBlockWith(clean, idx, 1_000, 2_000)).toBe(landed);
  });
});
