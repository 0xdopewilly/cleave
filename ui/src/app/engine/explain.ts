// Turns Lace, proof-server, indexer, Midnight.js and contract failures into sentences a person can act on.
// Errors are classified by their class name and registered code first (the SDK wraps the wallet's and the
// provider's failures, so the whole `cause` chain is read), and by message only after that.
// SPDX-License-Identifier: Apache-2.0
//
// No DOM: the root tests run it in Node.
import type { CircuitName } from './types';

export interface ExplainContext {
  /** The circuit being called, which words the contract's refusals. */
  circuit?: CircuitName;
  /** 'connect': Lace's connect window. 'tx' (default): a transaction. */
  phase?: 'connect' | 'tx';
  /** The transaction reached the network (Lace's submitTransaction answered). After that, never say "nothing was sent". */
  submitted?: boolean;
}

interface Link {
  name: string;
  code: string;
  reason: string;
  message: string;
}

/** The error and its causes, outermost first. */
function chainOf(e: unknown): Link[] {
  const out: Link[] = [];
  const seen = new Set<unknown>();
  for (let c: unknown = e, i = 0; c != null && i < 6 && !seen.has(c); c = (c as { cause?: unknown }).cause, i++) {
    seen.add(c);
    if (typeof c === 'string') {
      out.push({ name: '', code: '', reason: '', message: c });
      continue;
    }
    if (typeof c !== 'object') {
      out.push({ name: '', code: '', reason: '', message: String(c) });
      continue;
    }
    const x = c as { name?: unknown; code?: unknown; reason?: unknown; message?: unknown; constructor?: { name?: unknown } };
    const ctor = typeof x.constructor?.name === 'string' && x.constructor.name !== 'Object' ? x.constructor.name : '';
    out.push({
      name: typeof x.name === 'string' && x.name !== 'Error' ? x.name : ctor !== 'Error' ? ctor : '',
      code: typeof x.code === 'string' ? x.code : typeof x.code === 'number' ? String(x.code) : '',
      reason: typeof x.reason === 'string' ? x.reason : '',
      message: typeof x.message === 'string' ? x.message : '',
    });
  }
  return out;
}

/** A short, stable label for the fallback sentence: the error's code without the SDK's prefix, or its class. */
function shortCode(chain: Link[]): string {
  const c = chain.find((l) => l.code)?.code ?? chain.find((l) => l.name)?.name ?? '';
  return c.replace(/^MIDNIGHT_JS_(C|PR|U)_/, '').slice(0, 40);
}

/** Lace's own words, quoted, without an error-class prefix. */
function laceSaid(chain: Link[]): string {
  let words = '';
  for (const l of chain) {
    const m = (l.reason || l.message).replace(/^[\w.]*(Error|Exception)\w*:\s*/, '').trim();
    if (m) words = m;
  }
  if (!words) return '';
  return ` Lace said: “${words.length > 140 ? `${words.slice(0, 137)}…` : words}”`;
}

const has = (chain: Link[], test: (l: Link) => boolean) => chain.some(test);
const nameIs = (chain: Link[], ...names: string[]) => has(chain, (l) => names.includes(l.name));
const codeIs = (chain: Link[], re: RegExp) => has(chain, (l) => re.test(l.code));

export const MSG = {
  sent: 'Your transaction was sent to Midnight and is still confirming. This page picks it up when it lands, so don’t send it again.',
  zk: 'Couldn’t download the circuit files from this site. Reload the page and try again. Nothing was sent.',
  indexer: 'Couldn’t reach the Midnight Preview indexer. Try again in a moment. Nothing was sent.',
  network: 'Couldn’t reach the network. Check your connection and try again. Nothing was sent.',
  proofServer:
    'Could not reach the proof server. In Lace, set Settings › Midnight › Proof server to Local (localhost:6300) and make sure it is running. Nothing was sent.',
  proofFailed:
    'Your proof server could not prove this transaction. Reload the page and try again. If it fails again, check that Lace › Settings › Midnight › Proof server points to a running proof server (9.x). Nothing was sent.',
  busy: 'The proof server is busy. Try again in a few seconds.',
  declined: 'You declined in Lace, or its window closed. Nothing was sent.',
} as const;

/** The contract's own refusals ("failed assert: …"), in words. Checked before transport errors: they are definite. */
function contractRefusal(msg: string, circuit: CircuitName | undefined): string | undefined {
  if (/Not a member/i.test(msg)) return 'This key is not in the room yet. Join first.';
  if (/Handle already taken/i.test(msg)) return 'That handle is taken. Pick another.';
  if (/Key already in the room/i.test(msg)) return 'This key is already in the room.';
  if (/Directory is full/i.test(msg)) return 'The room is full. Nothing was sent.';
  if (/Only the admin/i.test(msg)) return 'Only the room operator can do that.';
  if (/Join the room first/i.test(msg)) return 'Join the room first.';
  if (/already signalled|already sealed for them/i.test(msg)) return 'You already sealed a half for them.';
  if (/Seal slot already used/i.test(msg))
    return 'Another seal from this key took that slot a moment ago, maybe in another tab. Try again in a moment. Nothing was sent.';
  if (/No signal slots left|No seals left/i.test(msg)) return 'All eight of your halves are sealed.';
  if (/Already matched/i.test(msg)) return 'This match is already recorded. There’s nothing more to send.';
  if (/Not mutual \(yet\)|Not mutual/i.test(msg)) return 'They haven’t answered your seal yet, so there’s no match to record. Nothing was sent.';
  if (/No such seal/i.test(msg))
    return 'This browser’s copy of that seal doesn’t match the ledger, so the match can’t be recorded from here. Their side can still record it. Nothing was sent.';
  if (/haven't sealed for them|haven’t sealed for them/i.test(msg))
    return 'This key has no seal for them on the ledger yet. If you just sealed, wait for it to land. Nothing was sent.';
  if (/Not a match/i.test(msg)) return circuit === 'stamp' ? 'Stamps are only for matches.' : 'Notes can only be sent after a match.';
  if (/Already stamped/i.test(msg)) return 'You already stamped this file.';
  if (/Operation 'stamp' is undefined|operation stamp|no stamp circuit/i.test(msg)) return 'This room doesn’t take stamps yet. Nothing was sent.';
  if (/Note already left/i.test(msg)) return 'You already sent your note for this match. Each side sends one.';
  if (/can't seal for yourself|can’t seal for yourself/i.test(msg)) return 'You can’t seal for yourself.';
  if (/Bad ephemeral|Reused ephemeral/i.test(msg)) return 'This seal’s one-time key was refused. Reload the page and try again. Nothing was sent.';
  return undefined;
}

function explainConnect(chain: Link[], msg: string): string {
  const code = chain.find((l) => l.code)?.code ?? '';
  if (code === 'PermissionRejected' || code === 'Rejected' || /reject|declin|cancel|closed the window|denied/i.test(msg))
    return 'Lace wasn’t connected: its window was closed or the request was declined. Press Connect Lace to try again.';
  if (/network mismatch|different network|wrong network|preprod|mainnet/i.test(msg))
    return 'Lace is on a different network. In Lace, switch Midnight to Preview, then press Connect Lace again.';
  if (code === 'Disconnected' || /disconnected/i.test(msg)) return 'Lace closed the connection. Press Connect Lace again.';
  if (/still syncing|syncing/i.test(msg)) return 'Lace is still syncing. Wait until it’s done, then press Connect Lace again.';
  if (code === 'InternalError') return `Lace couldn’t connect right now.${laceSaid(chain)} Open Lace, let it finish loading, then press Connect Lace again.`;
  if (code === 'InvalidRequest')
    return `Lace turned the connection request down.${laceSaid(chain)} Check that Lace is set to Midnight Preview, then press Connect Lace again.`;
  const c = shortCode(chain);
  return `Lace couldn’t connect. Press Connect Lace to try again.${c ? ` (${c})` : ''}`;
}

/** Turns a failure into a sentence a person can act on. Pass the circuit, or a context with the phase and whether the transaction was sent. */
export function explain(e: unknown, ctx: CircuitName | ExplainContext = {}): string {
  const { circuit, phase = 'tx', submitted = false } = typeof ctx === 'string' ? { circuit: ctx } : ctx;
  const chain = chainOf(e);
  const msg = chain.map((l) => `${l.name} ${l.code} ${l.reason} ${l.message}`).join(' | ');
  // Keep the full error in the console: Lace's reasons are the only clue when a transaction fails.
  console.error('[cleave] Lace / proof error', e);

  if (phase === 'connect') return explainConnect(chain, msg);

  // The chain ran it and refused it: definite, and nothing changed.
  if (nameIs(chain, 'TxFailedError') || codeIs(chain, /^MIDNIGHT_JS_C_TX_FAILED$/) || /\bFailEntirely\b/.test(msg)) {
    const refusal = contractRefusal(msg, circuit);
    if (refusal) return refusal.replace(/ Nothing was sent\.$/, ' Nothing changed on the ledger.');
    return circuit === 'confirm'
      ? 'Midnight ran the transaction and refused it, so nothing changed. The match may have just been recorded from the other side: wait for the next read.'
      : 'Midnight ran the transaction and refused it, so nothing changed on the ledger. Someone else’s move may have landed first. Wait a moment and try again.';
  }
  // Sent, and then the wait for the block failed (indexer down, page offline, a time limit): it may well land.
  if (submitted) return MSG.sent;

  const refusal = /failed assert/i.test(msg) ? contractRefusal(msg, circuit) : undefined;
  if (refusal) return refusal;

  if (codeIs(chain, /^PermissionRejected$/)) return 'Lace did not grant access to this site. Connect again and approve.';
  if (/user (rejected|declined|denied|cancel)|rejected by (the )?user|cancell?ed by (the )?user/i.test(msg)) return MSG.declined;
  if (codeIs(chain, /^Disconnected$/) || /\bdisconnected\b/i.test(msg)) return 'Lace disconnected. Connect again.';

  // By class and registered code: where the failure came from.
  if (
    nameIs(chain, 'ZkArtifactFetchError', 'EraMismatchError', 'ZKArtifactNotFoundError', 'ArtifactRuntimeVersionUnavailableError') ||
    codeIs(chain, /^MIDNIGHT_JS_(PR_ZK_ARTIFACT_|C_ERA_MISMATCH|PR_ARTIFACT_RUNTIME_VERSION)/)
  )
    return MSG.zk;
  if (
    nameIs(chain, 'IndexerQueryError', 'IndexerFormattedError', 'NetworkVersionReadFailedError') ||
    codeIs(chain, /^MIDNIGHT_JS_(PR_INDEXER_|C_NETWORK_VERSION_READ_FAILED)/)
  )
    return MSG.indexer;
  if (nameIs(chain, 'WatchTimeoutError') || codeIs(chain, /^MIDNIGHT_JS_PR_WATCH_TIMED_OUT$/)) return MSG.sent;
  if (/\b429\b|Too Many Requests|job capacity/i.test(msg)) return MSG.busy;
  if (nameIs(chain, 'ProofServerError') || codeIs(chain, /^MIDNIGHT_JS_PR_PROOF_SERVER_UNAVAILABLE$/)) return MSG.proofServer;
  const proving = /proveTx rejected/i.test(msg) || codeIs(chain, /^MIDNIGHT_JS_PR_PROOF_SERVER_REFUSED$/);
  if (proving && /Failed to fetch|NetworkError|ECONNREFUSED|localhost:6300|:6300\b/i.test(msg)) return MSG.proofServer;
  if (proving) return MSG.proofFailed;

  // The contract's refusals without the "failed assert" prefix (the wallet may reword them).
  const loose = contractRefusal(msg, circuit);
  if (loose) return loose;

  if (/insufficient|not enough (funds|dust|balance)|\bdust\b|\bfees?\b/i.test(msg))
    return 'Your Lace wallet has no tDUST to pay fees yet. Generate tDUST in Lace, then try again.';

  // The SDK wraps the wallet's failure as "<method> rejected the transaction" and keeps Lace's own words, redacted of
  // payloads, on `cause`. Say which step failed in plain words, and quote Lace.
  const step = /\b(balanceTx|submitTx)\b rejected/i.exec(msg)?.[1]?.toLowerCase();
  if (step) {
    const causes = chain.slice(1);
    const laceCode = causes.find((l) => l.code)?.code ?? '';
    const said = laceSaid(causes) || (laceCode ? ` (Lace: ${laceCode})` : '');
    const words = causes.map((l) => l.reason || l.message).join(' ');
    if (laceCode === 'Rejected' || /reject|declin|cancel/i.test(words)) return `${MSG.declined}${said}`;
    if (step === 'balancetx')
      return `Lace couldn’t add the fee, so nothing was sent. Open Lace, wait until it has finished syncing and shows tDUST, then try again.${said}`;
    return `The network didn’t take the transaction, so nothing was recorded. Try again in a minute.${said}`;
  }

  const top = chain[0];
  if (top?.code === 'Rejected') return MSG.declined;
  if (/still syncing/i.test(msg)) return 'Lace is still syncing. Wait until it’s done, then try again. Nothing was sent.';
  if (top?.code === 'InternalError') return `Lace hit a problem.${laceSaid(chain)} Open Lace, let it finish syncing, then try again. Nothing was sent.`;
  if (top?.code === 'InvalidRequest') return `Lace refused the request.${laceSaid(chain)} Reload the page and try again. Nothing was sent.`;
  if (/Failed to fetch|NetworkError|Load failed|ECONNREFUSED|ERR_NETWORK|ERR_CONNECTION/i.test(msg)) return MSG.network;
  if (has(chain, (l) => l.name === 'TimeoutError' || l.name === 'AbortError')) return MSG.network;

  const c = shortCode(chain);
  return `Something went wrong before the transaction was sent, so nothing was sent. Try again in a moment.${c ? ` (${c})` : ''}`;
}

/** A failure reading the room's ledger, in words: never a raw "Failed to fetch". */
export function explainRead(e: unknown): string {
  const chain = chainOf(e);
  const msg = chain.map((l) => `${l.name} ${l.code} ${l.message}`).join(' | ');
  if (/contract not found/i.test(msg)) return 'Could not find the room on Preview. It may be on an older contract. Nothing was sent.';
  if (/indexer 5\d\d|\b50[234]\b/.test(msg)) return 'The Midnight Preview indexer isn’t answering right now. Try again in a moment. Nothing was sent.';
  return 'Could not read the room on Preview. Check your connection and try again in a moment. Nothing was sent.';
}
