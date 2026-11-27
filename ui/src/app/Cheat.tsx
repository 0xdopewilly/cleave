import { useRef, useState } from 'react';
import { ATTACKS, type Attack, type AttackId, type CheatResult, type CheatStep, type Outcome, type StepResult } from './engine/cheat';
import './cheat.css';

// Try to cheat: the classic attacks on Cleave, played against the compiled contract in this tab. Each run deploys a
// throwaway room (engine/cheat-run.ts), so the Sandbox room is never touched. What a card shows after a run is what
// the run produced: the circuit that ran, and the exact error it threw. On Live the page is read-only.

type Run =
  | { state: 'running'; steps: CheatStep[] }
  | { state: 'done'; steps: CheatStep[]; result: CheatResult }
  | { state: 'error'; steps: CheatStep[]; error: string };

const VERDICT: Record<Outcome, string> = {
  refused: 'Refused',
  unreadable: 'Can’t decrypt',
  blind: 'Count only',
  works: 'Works, by design',
  'went-through': 'Went through',
};

/** What the deciding message is, by outcome. */
const SAYS: Record<Outcome, string> = {
  refused: 'The contract says',
  unreadable: 'Web Crypto says',
  blind: 'What you learn',
  works: 'What you learn',
  'went-through': 'What happened',
};

const STEP_WORD: Record<StepResult, string> = { landed: 'landed', refused: 'refused', found: 'found', nothing: 'nothing', failed: 'failed' };

const TALLY: [Outcome, string][] = [
  ['refused', 'refused'],
  ['unreadable', 'can’t decrypt'],
  ['blind', 'count only'],
  ['works', 'works by design'],
  ['went-through', 'went through'],
];

const pad2 = (n: number) => String(n).padStart(2, '0');
const load = () => import('./engine/cheat-run');

function Ext() {
  return (
    <svg viewBox="0 0 12 12" width="10" height="10" fill="none" aria-hidden className="cheat-ext">
      <path d="M4 2.5h5.5V8M9.5 2.5 3 9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Circuit({ name }: { name: string | null }) {
  return <span className={`cheat-circuit mono${name ? '' : ' is-local'}`}>{name ?? 'off-chain'}</span>;
}

function Source({ a }: { a: Attack }) {
  return (
    <a className="cheat-src mono" href={a.source.href} target="_blank" rel="noreferrer">
      {a.source.label}
      <Ext />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

/** What the attack runs into, before it is run (and all there is on Live). */
function Target({ a }: { a: Attack }) {
  return (
    <p className="cheat-target">
      <span className="label">Checked by</span>
      {a.expect.assert ? (
        <>
          <Circuit name={a.expect.circuit} />
          <code className="mono">assert(…, "{a.expect.assert}")</code>
        </>
      ) : (
        <span className="cheat-target-t">
          {a.id === 'read-note' ? 'AES-256-GCM, with a key only the pair can derive' : a.limit ? 'Nothing. This one works, as the threat model says.' : 'Hashes keyed by secrets the viewer doesn’t hold'}
        </span>
      )}
      <Source a={a} />
    </p>
  );
}

function Steps({ steps, running }: { steps: CheatStep[]; running: boolean }) {
  return (
    <ol className="cheat-steps" aria-label="Steps">
      {steps.map((s, i) => (
        <li key={i} className={`cheat-step is-${s.result}`}>
          <span className="cheat-step-n mono">{i + 1}</span>
          <Circuit name={s.circuit} />
          <span className="cheat-step-t">
            <span className="cheat-step-who mono">@{s.who.replace(/, /g, ', @')}</span> {s.label}
          </span>
          <span className={`cheat-step-r mono is-${s.result}`}>{STEP_WORD[s.result]}</span>
          {s.result !== 'landed' && <span className={`cheat-step-d${s.result === 'refused' || s.result === 'failed' ? ' mono' : ''}`}>{s.detail}</span>}
          {s.result === 'landed' && s.detail !== 'Landed.' && <span className="cheat-step-d">{s.detail}</span>}
        </li>
      ))}
      {running && (
        <li className="cheat-step is-pending" aria-hidden>
          <span className="cheat-step-n mono">{steps.length + 1}</span>
          <span className="spin" />
          <span className="cheat-step-t dim">{steps.length ? 'Next call…' : 'Deploying a throwaway room…'}</span>
        </li>
      )}
    </ol>
  );
}

function Result({ a, run }: { a: Attack; run: Run }) {
  if (run.state === 'running') return <p className="cheat-running mono">Running in a throwaway room…</p>;
  if (run.state === 'error')
    return (
      <p className="cheat-err">
        It didn’t run: <span className="mono">{run.error}</span>
      </p>
    );
  const r = run.result;
  const meta = [
    r.circuit ? 'no transaction' : a.id === 'read-note' ? 'on her device' : 'on your device',
    r.unchanged === true ? 'ledger unchanged' : r.unchanged === false ? 'ledger changed' : null,
    `${r.ms.toLocaleString()} ms`,
  ].filter(Boolean);
  return (
    <div className="cheat-res">
      <p className="cheat-verdict">
        <span className={`cheat-badge is-${r.outcome}`}>{VERDICT[r.outcome]}</span>
        <Circuit name={r.circuit} />
        <span className="cheat-meta mono">{meta.join(' · ')}</span>
      </p>
      <p className="cheat-says">
        <span className="label">{SAYS[r.outcome]}</span>
        <span className="cheat-msg mono">{r.message}</span>
      </p>
      <p className="cheat-why">
        <span className="label">{r.outcome === 'works' ? 'Why it works' : r.outcome === 'went-through' ? 'What it should do' : 'Why'}</span>
        <span>{a.why}</span>
      </p>
    </div>
  );
}

function Card({ a, n, run, live, disabled, onRun }: { a: Attack; n: number; run?: Run; live: boolean; disabled: boolean; onRun: () => void }) {
  const running = run?.state === 'running';
  const titleId = `cheat-${a.id}`;
  return (
    <li className={`card cheat-card${a.limit ? ' is-limit' : ''}${run ? ` is-${run.state}` : ''}`} aria-busy={running || undefined}>
      <div className="cheat-head">
        <span className="cheat-n mono" aria-hidden>
          {pad2(n)}
        </span>
        <div className="cheat-head-t">
          <h2 className="cheat-title" id={titleId}>
            {a.title}
            {a.limit && <span className="cheat-tag mono">Known limit</span>}
          </h2>
          <p className="cheat-tries">{a.tries}</p>
          {a.limit && <p className="cheat-limit">{a.limit}</p>}
        </div>
        {!live && (
          <button className="btn sm cheat-go" onClick={onRun} disabled={disabled} aria-describedby={titleId}>
            {running ? (
              <>
                <span className="spin" /> Running
              </>
            ) : run?.state === 'done' ? (
              'Run again'
            ) : (
              'Try it'
            )}
          </button>
        )}
      </div>
      {!run && <Target a={a} />}
      {/* Announced when a run starts and when it ends. The steps below are read on request, not announced one by one. */}
      <div role="status" className="cheat-status">
        {run && <Result a={a} run={run} />}
      </div>
      {run && run.steps.length + (running ? 1 : 0) > 0 && (
        <div className="cheat-trace">
          <p className="cheat-trace-h">
            <span className="label">What ran</span>
            {run.state === 'done' && <Source a={a} />}
          </p>
          <Steps steps={run.steps} running={running} />
        </div>
      )}
    </li>
  );
}

export function CheatPage({ live, onSandbox }: { live: boolean; onSandbox: () => void }) {
  const [runs, setRuns] = useState<Partial<Record<AttackId, Run>>>({});
  const [all, setAll] = useState<{ at: number } | null>(null);
  const busy = useRef(false);
  const [running, setRunning] = useState(false);

  const runOne = async (id: AttackId) => {
    setRuns((r) => ({ ...r, [id]: { state: 'running', steps: [] } }));
    try {
      const { runAttack } = await load();
      const result = await runAttack(id, (s) =>
        setRuns((r) => {
          const cur = r[id];
          return cur?.state === 'running' ? { ...r, [id]: { state: 'running', steps: [...cur.steps, s] } } : r;
        }),
      );
      setRuns((r) => ({ ...r, [id]: { state: 'done', steps: result.steps, result } }));
    } catch (e) {
      setRuns((r) => ({ ...r, [id]: { state: 'error', steps: r[id]?.steps ?? [], error: e instanceof Error ? e.message : String(e) } }));
    }
  };

  /** One run at a time: each run is a few hundred ms of simulator work on this thread. */
  const guard = async (fn: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setRunning(true);
    try {
      await fn();
    } finally {
      busy.current = false;
      setRunning(false);
      setAll(null);
    }
  };

  const runAll = () =>
    guard(async () => {
      for (let i = 0; i < ATTACKS.length; i++) {
        setAll({ at: i });
        await runOne(ATTACKS[i]!.id);
      }
    });

  const done = ATTACKS.map((a) => runs[a.id]).filter((r): r is Extract<Run, { state: 'done' }> => r?.state === 'done');
  const tally = TALLY.map(([o, w]) => [done.filter((r) => r.result.outcome === o).length, w] as const).filter(([c]) => c > 0);

  return (
    <div className="cheat">
      <section className={`card cheat-intro${live ? ' is-live' : ''}`} aria-label="About these attacks">
        <div className="cheat-intro-t">
          <p className="label">{live ? 'Read-only on Live' : `${ATTACKS.length} attacks · compiled contract v2 · this tab`}</p>
          <p>
            {live
              ? 'The attacks run in the Sandbox, against the same compiled contract, each in a throwaway room in your tab. Here you can read what each one tries and the check it meets. On Preview a call that fails an assert can’t be proved, so it never becomes a transaction.'
              : 'Each attack deploys its own throwaway room, makes the dishonest calls through the real circuits, and shows exactly what they threw. Your Sandbox room is not touched, and nothing goes over the network.'}
          </p>
        </div>
        <div className="cheat-intro-r">
          {live ? (
            <button className="btn solid sm" onClick={onSandbox}>
              Run them in the Sandbox
            </button>
          ) : (
            <button className="btn solid sm" onClick={runAll} disabled={running}>
              {all ? (
                <>
                  <span className="spin" /> Running {all.at + 1} of {ATTACKS.length}
                </>
              ) : (
                `Run all ${ATTACKS.length}`
              )}
            </button>
          )}
          {!live && (
            <p className="cheat-tally mono">
              {tally.length ? tally.map(([c, w]) => `${c} ${w}`).join(' · ') : 'Nothing run yet'}
            </p>
          )}
        </div>
      </section>
      <ol className="cheat-list">
        {ATTACKS.map((a, i) => (
          <Card key={a.id} a={a} n={i + 1} run={runs[a.id]} live={live} disabled={running} onRun={() => void guard(() => runOne(a.id))} />
        ))}
      </ol>
    </div>
  );
}
