// Cleave: the Live engine's error sentences (ui/src/app/engine/explain.ts), from synthetic errors shaped like the
// ones Lace, Midnight.js, the indexer and the contract really throw (the shapes the audit captured in the browser).
// SPDX-License-Identifier: Apache-2.0
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MSG, explain, explainRead } from '../../ui/src/app/engine/explain';

/** An error with a class name, a registered code and an optional cause, like the SDK's MidnightJsError subclasses. */
function err(name: string, message: string, extra: { code?: string; reason?: string; cause?: unknown } = {}): Error {
  const e = new Error(message, extra.cause === undefined ? undefined : { cause: extra.cause });
  e.name = name;
  return Object.assign(e, extra.code ? { code: extra.code } : {}, extra.reason ? { reason: extra.reason } : {});
}
/** A DApp connector APIError: a plain Error with type, code and reason. */
const lace = (code: string, reason: string) => Object.assign(new Error(reason), { type: 'DAppConnectorAPIError', code, reason });

let spy: ReturnType<typeof vi.spyOn>;
beforeAll(() => {
  spy = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => spy.mockRestore());

describe('explain: by class and code first', () => {
  it('circuit files that could not be downloaded are not blamed on the proof server', () => {
    const zk = err('ZkArtifactFetchError', 'Failed to fetch ZK artifact from https://x/zk/abc/compiler/contract-manifest.json', {
      code: 'MIDNIGHT_JS_PR_ZK_ARTIFACT_FETCH_FAILED',
      cause: new TypeError('Failed to fetch'),
    });
    expect(explain(zk, 'signal')).toBe(MSG.zk);
    const era = err('EraMismatchError', 'The ZK config provider for this operation could not report which compact-runtime built these artifacts', {
      code: 'MIDNIGHT_JS_C_ERA_MISMATCH',
      reason: 'artifact-era-undeclared',
    });
    expect(explain(era, 'admit')).toBe(MSG.zk);
    expect(explain(era, 'admit')).not.toMatch(/ERA_MISMATCH|artifact-era/);
  });

  it('an indexer failure before sending says so, and nothing was sent', () => {
    const e = err('IndexerQueryError', 'Response not successful: Received status code 502', { code: 'MIDNIGHT_JS_PR_INDEXER_QUERY_FAILED' });
    expect(explain(e, 'signal')).toBe(MSG.indexer);
    const offline = err('IndexerQueryError', 'Failed to fetch', { code: 'MIDNIGHT_JS_PR_INDEXER_QUERY_FAILED' });
    expect(explain(offline, 'signal')).toBe(MSG.indexer);
  });

  it('after submission, a failed wait says it was sent and is confirming, never "nothing was sent"', () => {
    const cases = [
      err('IndexerQueryError', 'Response not successful: Received status code 502', { code: 'MIDNIGHT_JS_PR_INDEXER_QUERY_FAILED' }),
      new TypeError('Failed to fetch'),
      err('WatchTimeoutError', 'watchForTxData timed out', { code: 'MIDNIGHT_JS_PR_WATCH_TIMED_OUT' }),
      new Error('something odd'),
    ];
    for (const e of cases) {
      const s = explain(e, { circuit: 'signal', submitted: true });
      expect(s).toBe(MSG.sent);
      expect(s).not.toMatch(/nothing was sent/i);
    }
  });

  it('an on-chain failure (FailEntirely) is one plain sentence, with no SDK code or message', () => {
    const e = err(
      'TxFailedError',
      "The call transaction for circuit 'confirm' on the contract at '7e16...' was recorded on chain with status 'FailEntirely' rather than 'SucceedEntirely' (transaction id 'x', hash 'y', block 1).",
      { code: 'MIDNIGHT_JS_C_TX_FAILED' },
    );
    const s = explain(e, { circuit: 'confirm', submitted: true });
    expect(s).toMatch(/refused it, so nothing changed/);
    expect(s).not.toMatch(/MIDNIGHT_JS|FailEntirely|transaction id/);
    expect(explain(e, 'signal')).toMatch(/nothing changed on the ledger/);
  });

  it('the proof server is named only when it is the proof server', () => {
    const down = err('ProviderFailedError', "proveTx rejected the transaction (circuit 'admit').", {
      code: 'MIDNIGHT_JS_C_PROVIDER_FAILED',
      cause: new TypeError('Failed to fetch'),
    });
    expect(explain(down, 'admit')).toBe(MSG.proofServer);
    const refused = err('ProviderFailedError', "proveTx rejected the transaction (circuit 'admit').", { code: 'MIDNIGHT_JS_C_PROVIDER_FAILED' });
    expect(explain(refused, 'admit')).toBe(MSG.proofFailed);
    expect(explain(err('ProofServerError', 'unavailable', { code: 'MIDNIGHT_JS_PR_PROOF_SERVER_UNAVAILABLE' }))).toBe(MSG.proofServer);
    // A bare network failure is the network, not the proof server.
    expect(explain(new TypeError('Failed to fetch'), 'signal')).toBe(MSG.network);
  });
});

describe('explain: the contract’s refusals', () => {
  const assert = (m: string) => err('CompactError', `failed assert: ${m}`);
  it('maps every assert a member can hit to a sentence', () => {
    expect(explain(assert('Already matched'), 'confirm')).toMatch(/already recorded/);
    expect(explain(assert('Not mutual (yet)'), 'confirm')).toMatch(/haven’t answered your seal yet/);
    expect(explain(assert('No such seal'), 'confirm')).toMatch(/doesn’t match the ledger/);
    expect(explain(assert("You haven't sealed for them"), 'respond')).toMatch(/no seal for them on the ledger/);
    expect(explain(assert('You already sealed for them'), 'signal')).toBe('You already sealed a half for them.');
    expect(explain(assert('No seals left'), 'signal')).toBe('All eight of your halves are sealed.');
    expect(explain(assert('Note already left'), 'leaveNote')).toMatch(/already sent your note/);
    expect(explain(assert('Not a match'), 'stamp')).toBe('Stamps are only for matches.');
    expect(explain(assert('Handle already taken'), 'admit')).toBe('That handle is taken. Pick another.');
  });

  it('a raced seal slot is not "all eight are sealed"', () => {
    const s = explain(assert('Seal slot already used'), 'signal');
    expect(s).not.toMatch(/All eight/);
    expect(s).toMatch(/took that slot/);
  });

  it('none of them leak the raw assert text', () => {
    for (const m of ['Already matched', 'Not mutual (yet)', 'No such seal', 'Seal slot already used']) expect(explain(assert(m), 'confirm')).not.toMatch(/failed assert/);
  });
});

describe('explain: Lace', () => {
  it('a connect window closed with code Rejected gets connect copy, not "rejected the transaction"', () => {
    const s = explain(lace('Rejected', 'User closed the window'), { phase: 'connect' });
    expect(s).toMatch(/Press Connect Lace/);
    expect(s).not.toMatch(/transaction|Nothing was sent/);
  });

  it('connect: wrong network, internal error and an unknown failure', () => {
    expect(explain(new Error('Network mismatch: wallet is on preprod'), { phase: 'connect' })).toMatch(/switch Midnight to Preview/);
    expect(explain(lace('InternalError', 'Something broke'), { phase: 'connect' })).toMatch(/Lace said: “Something broke”/);
    expect(explain(lace('InvalidRequest', 'Bad network id'), { phase: 'connect' })).toBe(
      'Lace turned the connection request down. Lace said: “Bad network id” Check that Lace is set to Midnight Preview, then press Connect Lace again.',
    );
    expect(explain(lace('SomethingNew', 'x'), { phase: 'connect' })).toBe('Lace couldn’t connect. Press Connect Lace to try again. (SomethingNew)');
  });

  it('an InternalError during a transaction is a sentence, not "InternalError: …"', () => {
    const s = explain(lace('InternalError', 'Wallet is still syncing'), 'signal');
    expect(s).toBe('Lace is still syncing. Wait until it’s done, then try again. Nothing was sent.');
    expect(explain(lace('InternalError', 'boom'), 'signal')).toMatch(/^Lace hit a problem\. Lace said: “boom”/);
  });

  it('declines, disconnects and fee problems', () => {
    expect(explain(lace('Rejected', 'User rejected'), 'signal')).toBe(MSG.declined);
    expect(explain(lace('Disconnected', 'gone'), 'signal')).toBe('Lace disconnected. Connect again.');
    expect(explain(lace('PermissionRejected', 'no'), 'signal')).toMatch(/did not grant access/);
    const bal = err('ProviderFailedError', 'balanceTx rejected the transaction', { cause: lace('InternalError', 'Insufficient funds') });
    expect(explain(bal, 'signal')).toMatch(/tDUST/);
    const sub = err('ProviderFailedError', 'submitTx rejected the transaction', { cause: lace('Rejected', 'User closed the window') });
    expect(explain(sub, 'signal')).toMatch(/^You declined in Lace/);
  });
});

describe('explain: the fallback', () => {
  it('is a plain sentence with the short code in parentheses, never `${code}: ${raw}`', () => {
    const e = err('SubmitRejectionUndiagnosedError', 'MIDNIGHT_JS_C_SUBMIT_REJECTION_UNDIAGNOSED: the node said 0x1234 something', {
      code: 'MIDNIGHT_JS_C_SUBMIT_REJECTION_UNDIAGNOSED',
    });
    const s = explain(e, 'signal');
    expect(s).toMatch(/\(SUBMIT_REJECTION_UNDIAGNOSED\)$/);
    expect(s).not.toMatch(/0x1234|MIDNIGHT_JS_C_/);
  });
});

describe('explainRead', () => {
  it('never shows a bare "Failed to fetch"', () => {
    expect(explainRead(new TypeError('Failed to fetch'))).toMatch(/^Could not read the room on Preview/);
    expect(explainRead(new Error('indexer 502'))).toMatch(/isn’t answering/);
    expect(explainRead(new Error('contract not found on Preview'))).toMatch(/older contract/);
  });
});
