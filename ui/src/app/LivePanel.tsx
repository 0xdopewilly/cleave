import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Engine, EngineView } from './engine/types';
import { EASE_OUT } from '../lib/motion';
import { Arrow } from '../components/Brand';
import { Since } from './Since';

// Live mode's front door: install Lace, connect, join the open room, and pay
// what this device owes the protocol. Every button that opens Lace calls the
// engine directly from the click, because the wallet popup needs the user gesture.

export const short = (s?: string) => (s ? `${s.slice(0, 14)}…${s.slice(-6)}` : '');

export function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function LivePanel({ engine, view, onMutual, bar = true }: { engine: Engine | null; view: EngineView; onMutual: (h: string) => void; bar?: boolean }) {
  const live = view.live;
  const [handle, setHandle] = useState('');
  const [joining, setJoining] = useState(false);
  const [err, setErr] = useState('');
  if (!live) return null;

  const owed = live.pending.confirm + live.pending.respond;
  const handleOk = /^[a-z0-9_.-]{2,24}$/.test(handle);

  const join = async () => {
    if (!engine?.join || !handleOk) return;
    setErr('');
    setJoining(true);
    try {
      await engine.join(handle);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setJoining(false);
    }
  };

  const sync = async () => {
    if (!engine?.sync) return;
    setErr('');
    try {
      const r = await engine.sync();
      if (r.mutualWith) onMutual(r.mutualWith);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  // Lace is a desktop browser extension, so on a phone the honest move is to watch the room and hand off the link.
  const onPhone = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

  let body: React.ReactNode;
  if (live.wallet === 'no-wallet' && onPhone) {
    const link = `${window.location.origin}/app?mode=live`;
    body = (
      <>
        <p className="live-title">You’re watching the open room live.</p>
        <p className="live-note">
          The room below is read straight from Midnight Preview. Sealing needs the Lace wallet, which runs in desktop Chrome or Edge. Open this page on a
          computer to take part, or try the full flow right here in Sandbox.
        </p>
        <div className="live-actions">
          <button
            className="btn solid"
            onClick={async () => {
              try {
                if (navigator.share) await navigator.share({ title: 'Cleave · live room', url: link });
                else await navigator.clipboard.writeText(link);
              } catch {
                /* share sheet dismissed */
              }
            }}
          >
            Send to my computer <Arrow />
          </button>
        </div>
      </>
    );
  } else if (live.wallet === 'no-wallet') {
    body = (
      <>
        <p className="live-title">Live mode needs the Lace wallet.</p>
        <ol className="live-steps">
          <li>Install Lace for Chrome or Edge, and create a Midnight wallet.</li>
          <li>Switch it to Preview. Get tNIGHT from the faucet and press Generate tDUST.</li>
          <li>Under Settings › Midnight, set the proof server to Local (http://localhost:6300).</li>
        </ol>
        <a className="btn solid" href="https://chromewebstore.google.com/detail/lace/gafhhkghbfjjkeiendhlofajokpaflmk" target="_blank" rel="noreferrer">
          Get Lace <Arrow />
        </a>
      </>
    );
  } else if (live.wallet === 'disconnected' || live.wallet === 'error') {
    body = (
      <>
        <p className="live-title">Connect Lace to enter the open room on Preview.</p>
        <p className="live-note">
          Your member key is made in this browser and stays here. Lace pays the fees and proves the transactions.
        </p>
        <button className="btn solid" onClick={() => engine?.connect?.()}>
          Connect Lace <Arrow />
        </button>
      </>
    );
  } else if (live.wallet === 'connecting') {
    body = (
      <p className="live-title">
        <span className="spin" /> Waiting for Lace…
      </p>
    );
  } else if (!live.joined) {
    body = (
      <>
        <p className="live-title">Pick a handle and join the room.</p>
        <p className="live-note">
          This is one Lace transaction, about 25 s. The open room’s operator key is public, so anyone can join. Real rooms keep it private.
        </p>
        <div className="live-join">
          <span className="live-at mono">@</span>
          <input
            className="live-input"
            value={handle}
            onChange={(e) => setHandle(e.target.value.toLowerCase())}
            placeholder="your-handle"
            maxLength={24}
            spellCheck={false}
            autoCapitalize="off"
            aria-label="Handle"
          />
          <button className="btn solid" onClick={join} disabled={!handleOk || joining || live.txInFlight}>
            {joining ? 'Joining…' : 'Join'}
          </button>
        </div>
      </>
    );
  } else {
    body = null;
  }

  // Without the status bar this is an action area only: nothing to do, nothing to show.
  if (!bar && !body && !live.txInFlight && !(live.joined && owed > 0) && !err && !live.error) return null;

  return (
    <section className={`live-panel${bar ? '' : ' no-bar'}`}>
      {bar && (
      <div className="live-bar mono">
        <span className={`live-dot is-${live.wallet}`} />
        <span>{live.wallet === 'connected' ? `Lace · ${short(live.address)}` : live.wallet === 'no-wallet' ? 'No wallet' : 'Lace not connected'}</span>
        <span className="dim">room {short(live.room)}</span>
        {live.joined && <span>@{live.handle}</span>}
        {live.lastRead && <span className="dim">read {new Date(live.lastRead).toLocaleTimeString()}</span>}
        {live.joined && engine?.exportIdentity && (
          <button className="btn sm live-backup" onClick={() => download(`cleave-key-${live.handle ?? 'member'}.json`, engine.exportIdentity!())}>
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden>
              <path d="M8 2.5v8M4.5 7 8 10.5 11.5 7M3 13.5h10" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Back up key
          </button>
        )}
      </div>
      )}

      <AnimatePresence mode="wait">
        {body && (
          <motion.div key={live.wallet + String(live.joined)} className="live-box" initial={{ opacity: 0, clipPath: 'inset(0 0 100% 0 round 16px)' }} animate={{ opacity: 1, clipPath: 'inset(0 0 0% 0 round 16px)' }} exit={{ opacity: 0, transition: { duration: 0.18 } }} transition={{ duration: 0.5, ease: EASE_OUT }}>
            {body}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {live.txInFlight && (
          <motion.p className="live-tx mono" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <span className="spin" /> {live.txLabel ?? 'Working on a transaction…'}
            {live.txStage && <span className="dim"> · {live.txStage}</span>} <Since t={live.txSince} />
          </motion.p>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {live.joined && owed > 0 && !live.txInFlight && (
          <motion.div className="live-owed" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 30 }}>
            <p>
              {live.pending.confirm > 0
                ? 'Someone answered your half. Record it to see if it fits.'
                : `${live.pending.respond} new half${live.pending.respond === 1 ? '' : 'ves'} for you to answer, so a match can land.`}
            </p>
            <button className="btn solid" onClick={sync}>
              {live.pending.confirm > 0 ? 'Record it' : 'Answer'} <Arrow />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {(err || live.error) && <p className="live-err mono">{err || live.error}</p>}
    </section>
  );
}
