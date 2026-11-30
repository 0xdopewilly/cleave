import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Engine, EngineView } from './engine/types';
import type { EngineMode } from './engine/useEngine';
import { Arrow, Mark, ThemeToggle } from '../components/Brand';
import { follow } from '../components/Nav';
import { EASE_OUT } from '../lib/motion';
import { TxStage } from './Since';
import { ProfileForm, ProfilePreview, profileBlockers } from './ProfileForm';
import { Avatar } from './bits';
import { RestoreKey } from './SeatKey';
import { RoomInfo } from './RoomInfo';
import { SendToComputer } from './ShareProfile';
import { touchFirst } from '../lib/media';
import { emptyProfile, HANDLE, isHidden, type Profile } from './profileKit';
import { detectWallet, waitForWallet } from './engine/wallet-detect';
import { ROOM_NAME, ROOM_NUMBER } from '../../../src/room-public';

// The front door. One decision (try it here, or go live), a handle, a short public profile, one button.
// No accounts, no email, no password: your seat is a key made on this device and admitted to the room.

const LAST = 'cleave-last-handle';
const LAST_PROFILE = 'cleave-last-profile';

/** Forgets the handle and profile the front door remembers for prefilling (on sign-out). */
export function forgetOnboardDraft() {
  try {
    localStorage.removeItem(LAST);
    localStorage.removeItem(LAST_PROFILE);
  } catch {
    /* storage blocked: nothing was kept */
  }
}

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

/** The profile typed last time on this device, so starting over doesn't mean typing it again. */
function readLastProfile(): Profile {
  try {
    const p = JSON.parse(localStorage.getItem(LAST_PROFILE) ?? 'null') as Partial<Profile> | null;
    if (!p || typeof p !== 'object') return emptyProfile();
    return {
      headline: typeof p.headline === 'string' ? p.headline : '',
      about: typeof p.about === 'string' ? p.about : '',
      link: typeof p.link === 'string' ? p.link : '',
      openTo: Array.isArray(p.openTo) ? p.openTo.filter((k) => typeof k === 'string') : [],
    };
  } catch {
    return emptyProfile();
  }
}

/**
 * Lace, as this page can see it before the live engine reports: found at once if it is injected already, otherwise
 * "checking" while Lace has a moment to inject itself after the page loads, then found or not. Never "found" on a guess.
 * After "not found" it keeps looking, once a second, while active: Lace can inject itself late (a slow machine, a
 * wallet unlocked after the page opened), and the page should say "Lace found" when it does.
 */
function useLaceProbe(active: boolean): 'checking' | 'found' | 'none' {
  const [st, setSt] = useState<'checking' | 'found' | 'none'>(() => (detectWallet() ? 'found' : 'checking'));
  useEffect(() => {
    if (!active || st === 'found') return;
    let alive = true;
    if (st === 'checking') {
      void waitForWallet(3000).then((found) => alive && setSt(found ? 'found' : 'none'));
      return () => {
        alive = false;
      };
    }
    const t = window.setInterval(() => detectWallet() && setSt('found'), 1000);
    return () => window.clearInterval(t);
  }, [active, st]);
  return st;
}

const clean = (p: Profile): Profile => ({ headline: p.headline.trim(), about: p.about.trim(), link: p.link.trim(), openTo: p.openTo });

/** The handle you picked, with a way back to change it. */
function Who({ handle, onChange }: { handle: string; onChange: () => void }) {
  return (
    <div className="ob-who">
      <Avatar handle={handle} size={36} />
      <span className="ob-who-t">
        <span className="ob-who-l">Joining as</span>
        <b data-seal>@{handle}</b>
      </span>
      <button type="button" className="btn sm ghost" onClick={onChange}>
        Change
      </button>
    </div>
  );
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
          // A typed or pasted "@" is the prefix already shown: drop it rather than call the handle invalid.
          onChange={(e) => onChange(e.target.value.toLowerCase().replace(/\s+/g, '').replace(/^@+/, ''))}
          placeholder="your-handle"
          maxLength={24}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoFocus={autoFocus}
          enterKeyHint="go"
        />
      </span>
      <span className="ob-hint">
        {dup
          ? isHidden(value)
            ? `Handles starting with “probe” are kept for test seats. Pick another.`
            : `@${value} is already in this room.`
          : bad
            ? 'Letters, numbers, dots, dashes or underscores. 2–24 long.'
            : 'This is how people find you in the room.'}
      </span>
    </label>
  );
}

export function Onboard({
  mode,
  setMode,
  engine,
  view,
  error,
  retry,
  want,
  onWatch,
}: {
  mode: EngineMode;
  setMode: (m: EngineMode) => void;
  engine: Engine | null;
  view: EngineView;
  error: string | null;
  /** Loads the engine again after a failed load (useEngine's retry). */
  retry?: () => void;
  /** The member whose profile brought you here: it opens again once you have a seat. */
  want?: string | null;
  onWatch: () => void;
}) {
  const [handle, setHandle] = useState(readLast);
  const [profile, setProfile] = useState<Profile>(readLastProfile);
  const [phase, setPhase] = useState<'form' | 'profile' | 'key' | 'admit' | 'done'>('form');
  const [liveStep, setLiveStep] = useState<'handle' | 'profile'>('handle');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [retries, setRetries] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  // Test seats are left out of the room's list but still hold their handles: they count as taken here too.
  const listed = view.directory.map((d) => d.handle);
  const taken = isHidden(handle) && !listed.includes(handle) ? [...listed, handle] : listed;
  const ok = HANDLE.test(handle) && !taken.includes(handle);
  const blockers = profileBlockers(profile);
  const profileOk = blockers.length === 0;
  // Say what's wrong only once there's something to be wrong about.
  const shownBlockers = profile.headline.trim() ? blockers : [];
  const live = view.live;
  const onPhone = touchFirst();

  // An error is about what was submitted: once the handle or the profile changes, it no longer applies.
  useEffect(() => setErr(''), [mode, handle, profile]);

  const remember = () => {
    try {
      localStorage.setItem(LAST, handle);
      localStorage.setItem(LAST_PROFILE, JSON.stringify(clean(profile)));
    } catch {
      /* storage blocked */
    }
  };

  const joinSandbox = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phase === 'form') {
      if (ok) setPhase('profile');
      return;
    }
    if (!engine?.join || !ok || !profileOk || phase !== 'profile') return;
    setErr('');
    remember();
    setPhase('key');
    try {
      await new Promise((r) => setTimeout(r, 520));
      setPhase('admit');
      await engine.join(handle, clean(profile));
      setPhase('done');
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
      setPhase('profile');
    }
  };

  const joinLive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!engine?.join || !ok || !profileOk || busy) return;
    setErr('');
    setBusy(true);
    remember();
    try {
      await engine.join(handle, clean(profile));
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
            <button className="btn solid lg ob-go" type="submit" disabled={!ok}>
              Next: your profile <Arrow />
            </button>
          </motion.div>
        ) : phase === 'profile' ? (
          <motion.div key="p" className="ob-fields" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.35, ease: EASE_OUT }}>
            <Who handle={handle} onChange={() => setPhase('form')} />
            {/* The room finished loading after the handle was picked, and it has this handle already. */}
            {view.ready && HANDLE.test(handle) && taken.includes(handle) && (
              <p className="fld-err" role="alert">
                {isHidden(handle) ? 'Handles starting with “probe” are kept for test seats.' : `@${handle} is already in this room.`} Press Change to pick another.
              </p>
            )}
            <ProfileForm value={profile} onChange={setProfile} autoFocus={!onPhone} />
            <ProfilePreview handle={handle} profile={profile} />
            {shownBlockers.length > 0 && <p className="fld-err">{shownBlockers.join(' ')}</p>}
            {!profileOk && shownBlockers.length === 0 && (
              <p className="ob-why" id="ob-why">
                Add a headline to take your seat: one line on what you do.
              </p>
            )}
            <button
              className="btn solid lg ob-go"
              type="submit"
              disabled={!ok || !profileOk || !view.ready || !engine}
              aria-describedby={!profileOk && shownBlockers.length === 0 ? 'ob-why' : undefined}
            >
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
            <p className="ob-fine">Your profile is public. Who you seal for never is.</p>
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
  // Until the live engine has read the room, its wallet state is unknown. Lace is a desktop extension, so a phone
  // starts from "no wallet" rather than a moment of desktop steps.
  // Before it reports, this page looks for Lace itself, and says it is looking rather than guess.
  // It stays on while the engine says "no wallet" too (desktop), so a Lace that injects late still turns up here.
  const probe = useLaceProbe(mode === 'live' && (!live?.wallet || live.wallet === 'no-wallet') && !onPhone);
  const wallet =
    live?.wallet === 'no-wallet' && probe === 'found' && !onPhone
      ? 'disconnected'
      : (live?.wallet ?? (onPhone || probe === 'none' ? 'no-wallet' : probe === 'found' ? 'disconnected' : 'checking'));
  const phoneNoLace = onPhone && mode === 'live' && wallet === 'no-wallet';
  const s1: StepState = wallet === 'checking' ? 'doing' : wallet === 'no-wallet' ? 'now' : 'done';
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
            {/* With a profile link, the banner above already has this button. */}
            {!want && (
              <SendToComputer className="btn">
                Send to my computer
              </SendToComputer>
            )}
          </div>
        </div>
      ) : (
        <ol className="ob-steps">
          <Step n={1} state={s1} title={s1 === 'done' ? 'Lace found' : s1 === 'doing' ? 'Checking for Lace…' : 'Install Lace'}>
            {s1 === 'now' && (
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
          <Step n={3} state={s3} title={working ? live?.txLabel ?? `Joining as @${handle}` : liveStep === 'profile' && s3 === 'now' ? 'Write your profile and join' : 'Pick a handle and join'}>
            {s3 === 'now' && liveStep === 'handle' && (
              <form
                className="ob-fields"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (ok) setLiveStep('profile');
                }}
              >
                <HandleField value={handle} onChange={setHandle} taken={taken} />
                <button className="btn solid ob-go" type="submit" disabled={!ok}>
                  Next: your profile <Arrow />
                </button>
              </form>
            )}
            {s3 === 'now' && liveStep === 'profile' && (
              <form className="ob-fields" onSubmit={joinLive}>
                <Who handle={handle} onChange={() => setLiveStep('handle')} />
                <ProfileForm value={profile} onChange={setProfile} />
                <ProfilePreview handle={handle} profile={profile} />
                {shownBlockers.length > 0 && <p className="fld-err">{shownBlockers.join(' ')}</p>}
                {!profileOk && shownBlockers.length === 0 && <p className="ob-why">Add a headline to join: one line on what you do.</p>}
                <button className="btn solid ob-go" type="submit" disabled={!ok || !profileOk}>
                  Join the open room <Arrow />
                </button>
                <p className="ob-step-d">One Lace approval, then about 30 s for the proof and the block. Your profile goes on chain with your key. Back the key up afterwards.</p>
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
      {engine?.importIdentity && (
        <div className="ob-alt ob-restore">
          <span>Already have a seat?</span>
          <RestoreKey engine={engine} />
        </div>
      )}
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
          <div className="ob-eyebrow-row">
            <span className="eyebrow">
              Room {ROOM_NUMBER} <span className="n">· {ROOM_NAME}</span>
            </span>
            <RoomInfo room={`Room ${ROOM_NUMBER} · ${ROOM_NAME}`} isLive={mode === 'live'} address={live?.room} />
          </div>
          <h1 className="ob-title">Get your seat.</h1>
          <p className="lead">
            Take a seat with a short public profile, then seal a half for anyone in the room. They only find out if they seal one for you too. No account,
            no email, no password.
          </p>
        </motion.div>

        {want && (
          <motion.div className="ob-want" role="status" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE_OUT, delay: 0.04 }}>
            <Avatar handle={want} size={36} />
            <p className="ob-want-t">
              <b>
                You followed a link to @{want}.
              </b>{' '}
              {phoneNoLace
                ? 'Lace runs on a computer, so send yourself this link and take a seat there.'
                : mode === 'live'
                  ? 'Take a seat and their profile opens again, ready to seal.'
                  : 'Take a seat and their profile opens next, if the Sandbox cast has them.'}
            </p>
            {mode === 'live' && (
              <div className="ob-want-acts">
                {phoneNoLace && (
                  <SendToComputer handle={want} className="btn solid sm">
                    Send to my computer
                  </SendToComputer>
                )}
                <button type="button" className="btn sm ghost" onClick={onWatch}>
                  <span>
                    Back to @{want}
                  </span>
                </button>
              </div>
            )}
          </motion.div>
        )}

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
                  // Keep what you typed; only a join in progress starts over.
                  setPhase((p) => (p === 'profile' ? p : 'form'));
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

          {/* Shown once: a join that failed with the same message the Live steps already show (Lace disconnected…) isn't
              repeated. Step 2 only shows it while that step is open; once the wallet is connected it is here or nowhere. */}
          {err && !(err === live?.error && mode === 'live' && (s2 === 'now' || s2 === 'doing')) && (
            <p className="ob-err mono" role="alert">
              {err}
            </p>
          )}
          {!err && error && (
            <div className="ob-load-err" role="alert">
              <p className="ob-err mono">Couldn’t start {mode === 'live' ? 'Live' : 'the Sandbox'}: {error}</p>
              <div className="ob-row">
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => {
                    setRetries((n) => n + 1);
                    retry?.();
                  }}
                >
                  Try again
                </button>
                {/* A module the browser failed to download can stay failed until the page reloads. */}
                {retries >= 2 && (
                  <button type="button" className="btn sm ghost" onClick={() => window.location.reload()}>
                    Reload the page
                  </button>
                )}
              </div>
            </div>
          )}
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
