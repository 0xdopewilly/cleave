import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Engine, EngineView } from './engine/types';
import type { EngineMode } from './engine/useEngine';
import { Arrow, Mark, ThemeToggle } from '../components/Brand';
import { follow } from '../components/Nav';
import { EASE_OUT } from '../lib/motion';
import { TxStage } from './Since';

// The front door. One decision (try it here, or go live), one field (a handle), one button.
// No accounts, no email, no password: your seat is a key made on this device and admitted to the room.

const HANDLE = /^[a-z0-9_.-]{2,24}$/;
const LAST = 'cleave-last-handle';

const MODES: { k: EngineMode; t: string; d: string; meta: string }[] = [
  { k: 'sandbox', t: 'Try it now', d: 'No wallet. The real Cleave contract runs in this tab, and the other members are simulated.', meta: 'Sandbox · about 30 s' },
  { k: 'live', t: 'Live on Midnight', d: 'Real proofs and real transactions in the open room on Midnight Preview. Needs the Lace wallet.', meta: 'Preview · about 2 min' },
];

// now = waiting on you (highlighted number); doing = actually working (spinner).
type StepState = 'todo' | 'now' | 'doing' | 'done';

function Step({ n, state, title, children }: { n: number; state: StepState; title: string; children?: React.ReactNode }) {
  return (
    <li className={`ob-step is-${state}`}>
      <span className="ob-step-dot" aria-hidden>
        <AnimatePresence mode="popLayout" initial={false}>
          {state === 'done' ? (
            <motion.svg key="ok" viewBox="0 0 16 16" width="12" height="12" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 600, damping: 26 }}>
              <path d="m3.5 8.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </motion.svg>
          ) : state === 'doing' ? (
            <motion.span key="spin" className="spin" initial={{ opacity: 0 }} animate={{ opacity: 1 }} />
          ) : (
            <motion.span key="n" className="mono" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              {n}
            </motion.span>
          )}
        </AnimatePresence>
      </span>
      <div className="ob-step-body">
        <p className="ob-step-t">{title}</p>
        {children}
      </div>
    </li>
  );
}

function CopyLine({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="ob-copy mono"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          window.setTimeout(() => setDone(false), 1600);
        } catch {
          /* clipboard blocked */
        }
      }}
    >
      <span className="ob-copy-t">
        <span className="ob-copy-p" aria-hidden>
          $
        </span>
        {text}
      </span>
      <span className="ob-copy-b">{done ? 'Copied' : 'Copy'}</span>
    </button>
  );
}

function readLast() {
  try {
    return localStorage.getItem(LAST) ?? '';
  } catch {
    return '';
  }
}

function HandleField({ value, onChange, taken, autoFocus }: { value: string; onChange: (v: string) => void; taken?: string[]; autoFocus?: boolean }) {
  const bad = value.length > 0 && !HANDLE.test(value);
  const dup = taken?.includes(value);
  return (
    <label className={`ob-field${bad || dup ? ' is-bad' : ''}`}>
      <span className="ob-field-l">Handle</span>
      <span className="ob-input-wrap">
        <span className="ob-at mono">@</span>
        <input
          className="ob-input"
          value={value}
          onChange={(e) => onChange(e.target.value.toLowerCase().replace(/\s+/g, ''))}
          placeholder="your-handle"
          maxLength={24}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoFocus={autoFocus}
          enterKeyHint="go"
        />
      </span>
      <span className="ob-hint">{dup ? `@${value} is already in this room.` : bad ? 'Letters, numbers, dots, dashes or underscores. 2–24 long.' : 'This is how people find you in the room.'}</span>
    </label>
  );
}

export function Onboard({
  mode,
  setMode,
  engine,
  view,
  error,
  onWatch,
}: {
  mode: EngineMode;
  setMode: (m: EngineMode) => void;
  engine: Engine | null;
  view: EngineView;
  error: string | null;
  onWatch: () => void;
}) {
  const [handle, setHandle] = useState(readLast);
  const [role, setRole] = useState('');
  const [phase, setPhase] = useState<'form' | 'key' | 'admit' | 'done'>('form');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const taken = view.directory.map((d) => d.handle);
  const ok = HANDLE.test(handle) && !taken.includes(handle);
  const live = view.live;
  const onPhone = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

  useEffect(() => setErr(''), [mode]);

  const remember = () => {
    try {
      localStorage.setItem(LAST, handle);
    } catch {
      /* storage blocked */
    }
  };

  const joinSandbox = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!engine?.join || !ok || phase !== 'form') return;
    setErr('');
    remember();
    setPhase('key');
    try {
      await new Promise((r) => setTimeout(r, 520));
      setPhase('admit');
      await engine.join(handle, { role });
      setPhase('done');
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
      setPhase('form');
    }
  };

  const joinLive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!engine?.join || !ok || busy) return;
    setErr('');
    setBusy(true);
    remember();
    try {
      await engine.join(handle);
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    } finally {
      setBusy(false);
    }
  };

  const sandboxBody = (
    <form ref={formRef} className="ob-form" onSubmit={joinSandbox}>
      <AnimatePresence mode="wait" initial={false}>
        {phase === 'form' ? (
          <motion.div key="f" className="ob-fields" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.35, ease: EASE_OUT }}>
            <HandleField value={handle} onChange={setHandle} taken={taken} autoFocus={!onPhone} />
            <label className="ob-field">
              <span className="ob-field-l">
                What you do <span className="dim">· optional</span>
              </span>
              <input className="ob-input plain" value={role} onChange={(e) => setRole(e.target.value)} placeholder="Engineer, open to new roles" maxLength={48} />
            </label>
            <button className="btn solid lg ob-go" type="submit" disabled={!ok || !view.ready || !engine}>
              {view.ready ? (
                <>
                  Take my seat <Arrow />
                </>
              ) : (
                <>
                  <span className="spin" /> Opening the room…
                </>
              )}
            </button>
          </motion.div>
        ) : (
          <motion.ol key="p" className="ob-steps" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
            <Step n={1} state={phase === 'key' ? 'doing' : 'done'} title="Making your key on this device">
              <p className="ob-step-d">A secret only this tab holds. Cleave never sees it.</p>
            </Step>
            <Step n={2} state={phase === 'key' ? 'todo' : phase === 'admit' ? 'doing' : 'done'} title={`The room admits @${handle}`}>
              <p className="ob-step-d">Your public key joins the room’s member tree, so you can prove you belong without saying who you are.</p>
            </Step>
            <Step n={3} state={phase === 'done' ? 'done' : 'todo'} title="You’re in" />
          </motion.ol>
        )}
      </AnimatePresence>
    </form>
  );

  // Live: three steps that tick themselves off as the wallet connects and the join lands.
  const wallet = live?.wallet ?? 'disconnected';
  const s1: StepState = wallet === 'no-wallet' ? 'now' : 'done';
  const s2: StepState = wallet === 'connected' ? 'done' : wallet === 'connecting' ? 'doing' : s1 === 'done' ? 'now' : 'todo';
  const working = !!live?.txInFlight || busy;
  const s3: StepState = live?.joined ? 'done' : working ? 'doing' : s2 === 'done' ? 'now' : 'todo';

  const liveBody = (
    <div className="ob-form">
      {onPhone && wallet === 'no-wallet' ? (
        <div className="ob-phone">
          <p>
            Lace, the Midnight wallet, runs in desktop Chrome or Edge. You can watch the live room from this phone, or send the link to your computer to take a
            seat.
          </p>
          <div className="ob-row">
            <button className="btn solid" type="button" onClick={onWatch}>
              Watch the room <Arrow />
            </button>
            <button
              className="btn"
              type="button"
              onClick={async () => {
                const link = `${window.location.origin}/app?mode=live`;
                try {
                  if (navigator.share) await navigator.share({ title: 'Cleave · live room', url: link });
                  else await navigator.clipboard.writeText(link);
                } catch {
                  /* dismissed */
                }
              }}
            >
              Send to my computer
            </button>
          </div>
        </div>
      ) : (
        <ol className="ob-steps">
          <Step n={1} state={s1} title={s1 === 'done' ? 'Lace found' : 'Install Lace'}>
            {s1 !== 'done' && (
              <>
                <p className="ob-step-d">Add Lace to Chrome, create a wallet, switch it to Preview, get tNIGHT from the faucet and generate tDUST. Then reload this page.</p>
                <div className="ob-row">
                  <a className="btn solid sm" href="https://chromewebstore.google.com/detail/lace/gafhhkghbfjjkeiendhlofajokpaflmk" target="_blank" rel="noreferrer">
                    Get Lace <Arrow />
                  </a>
                  <a className="btn sm" href="/docs/quickstart">
                    Step-by-step guide
                  </a>
                </div>
              </>
            )}
          </Step>
          <Step n={2} state={s2} title={wallet === 'connected' ? 'Wallet connected' : 'Connect your wallet'}>
            {(s2 === 'now' || s2 === 'doing') && (
              <>
                <p className="ob-step-d">
                  Lace pays the fees. Your proofs are made on your own computer, so your secrets never leave it: run Midnight’s proof server, then in Lace set
                  Settings › Midnight › Proof server to Local (localhost:6300).
                </p>
                <CopyLine text="docker run -d -p 127.0.0.1:6300:6300 midnightntwrk/proof-server:9.0.2" />
                <div className="ob-row">
                  <button className="btn solid sm" type="button" onClick={() => engine?.connect?.()} disabled={wallet === 'connecting' || !engine}>
                    {wallet === 'connecting' ? (
                      <>
                        <span className="spin" /> Waiting for Lace…
                      </>
                    ) : (
                      <>
                        Connect Lace <Arrow />
                      </>
                    )}
                  </button>
                </div>
                {live?.error && <p className="ob-err mono">{live.error}</p>}
              </>
            )}
          </Step>
          <Step n={3} state={s3} title={working ? live?.txLabel ?? `Joining as @${handle}` : 'Pick a handle and join'}>
            {s3 === 'now' && (
              <form className="ob-fields" onSubmit={joinLive}>
                <HandleField value={handle} onChange={setHandle} taken={taken} />
                <button className="btn solid ob-go" type="submit" disabled={!ok}>
                  Join the open room <Arrow />
                </button>
                <p className="ob-step-d">One Lace approval, then about 30 s for the proof and the block. Your key is made in this browser; back it up afterwards.</p>
              </form>
            )}
            {working && (
              <>
                <TxStage stage={live?.txStage ?? 'Checking the room'} since={live?.txSince} />
                <p className="ob-step-d">About 30 s in all: a few seconds to make the proof, your approval in Lace, then the next block. Keep this tab open.</p>
              </>
            )}
          </Step>
        </ol>
      )}
      <div className="ob-alt">
        <span>Not ready to connect?</span>
        <button type="button" className="btn sm" onClick={onWatch}>
          Watch the live room <Arrow />
        </button>
      </div>
    </div>
  );

  return (
    <main className="app onboard">
      <header className="ob-bar">
        <a
          className="side-brand"
          href="/"
          onClick={(e) => {
            e.preventDefault();
            follow('/');
          }}
        >
          <Mark size={22} />
          <span>Cleave</span>
        </a>
        <div className="ob-bar-r">
          <ThemeToggle />
          <a
            className="side-site"
            href="/"
            onClick={(e) => {
              e.preventDefault();
              follow('/');
            }}
          >
            Website
            <svg viewBox="0 0 12 12" width="11" height="11" fill="none" aria-hidden>
              <path d="M4 2.5h5.5V8M9.5 2.5 3 9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </a>
        </div>
      </header>
      <div className="wrap ob">
        <motion.div className="ob-head" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: EASE_OUT }}>
          <span className="eyebrow">
            Room 01 <span className="n">· Hiring</span>
          </span>
          <h1 className="ob-title">Get your seat.</h1>
          <p className="lead">
            Take a seat, then seal a half for anyone in the room. They only find out if they seal one for you too. No account, no email, no password.
          </p>
        </motion.div>

        <motion.div className="ob-card" initial={{ opacity: 0, y: 22 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: EASE_OUT, delay: 0.08 }}>
          <div className="ob-modes" role="radiogroup" aria-label="How do you want to start?">
            {MODES.map((m) => (
              <button
                key={m.k}
                type="button"
                role="radio"
                aria-checked={mode === m.k}
                className={`ob-mode${mode === m.k ? ' is-on' : ''}`}
                onClick={() => {
                  setMode(m.k);
                  setPhase('form');
                }}
              >
                {mode === m.k && <motion.span layoutId="ob-mode" className="ob-mode-bg" transition={{ type: 'spring', stiffness: 480, damping: 38 }} />}
                <span className="ob-mode-top">
                  <span className="ob-radio" aria-hidden />
                  <span className="ob-mode-t">{m.t}</span>
                </span>
                <span className="ob-mode-d">{m.d}</span>
                <span className="ob-mode-m mono">{m.meta}</span>
              </button>
            ))}
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={mode} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.35, ease: EASE_OUT }}>
              {mode === 'sandbox' ? sandboxBody : liveBody}
            </motion.div>
          </AnimatePresence>

          {(err || error) && <p className="ob-err mono">{err || `Couldn’t start: ${error}`}</p>}
        </motion.div>

        <p className="ob-foot">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden>
            <rect x="3" y="7" width="10" height="7" rx="2" stroke="currentColor" strokeWidth="1.4" />
            <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" stroke="currentColor" strokeWidth="1.4" />
          </svg>
          Your key never leaves this device. Interest you seal is only ever revealed if it’s mutual.
        </p>
      </div>
    </main>
  );
}
