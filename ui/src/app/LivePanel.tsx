import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Engine, EngineView } from './engine/types';
import { EASE_OUT } from '../lib/motion';

// Live mode's front door: install Lace, connect, join the open room, and pay
// what this device owes the protocol. Every button that opens Lace calls the
// engine directly from the click, because the wallet popup needs the user gesture.

const short = (s?: string) => (s ? `${s.slice(0, 14)}…${s.slice(-6)}` : '');

function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function LivePanel({ engine, view, onMutual }: { engine: Engine | null; view: EngineView; onMutual: (h: string) => void }) {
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

  let body: React.ReactNode;
  if (live.wallet === 'no-wallet') {
    body = (
      <>
        <p className="live-title">Live mode needs the Lace wallet.</p>
        <ol className="live-steps">
          <li>Install Lace for Chrome or Edge, and create a Midnight wallet.</li>
          <li>Switch it to Preview. Get tNIGHT from the faucet and press Generate tDUST.</li>
          <li>Under Settings › Midnight, set the proof server to Local (http://localhost:6300).</li>
        </ol>
        <a className="btn live-btn" href="https://chromewebstore.google.com/detail/lace/gafhhkghbfjjkeiendhlofajokpaflmk" target="_blank" rel="noreferrer">
          Get Lace <span className="arrow">↗</span>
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
        <button className="btn solid live-btn" onClick={() => engine?.connect?.()}>
          Connect Lace <span className="arrow">→</span>
        </button>
      </>
    );
  } else if (live.wallet === 'connecting') {
    body = <p className="live-title live-pulse">Waiting for Lace…</p>;
  } else if (!live.joined) {
    body = (
      <>
        <p className="live-title">Pick a handle and join the room.</p>
        <p className="live-note">
          This is one Lace transaction, about 25 s. The open room’s operator key is public, so anyone can join. Real rooms keep it private.
        </p>
        <div className="live-join">
          <span className="live-at">@</span>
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

  return (
    <section className="live-panel">
      <div className="live-bar mono">
        <span className={`live-dot is-${live.wallet}`} />
        <span>{live.wallet === 'connected' ? `Lace · ${short(live.address)}` : live.wallet === 'no-wallet' ? 'No wallet' : 'Lace not connected'}</span>
        <span className="muted">room {short(live.room)}</span>
        {live.joined && <span>@{live.handle}</span>}
        {live.lastRead && <span className="muted">read {new Date(live.lastRead).toLocaleTimeString()}</span>}
        {live.joined && engine?.exportIdentity && (
          <button className="label live-backup" onClick={() => download(`cleave-key-${live.handle ?? 'member'}.json`, engine.exportIdentity!())}>
            Back up key ↓
          </button>
        )}
      </div>

      <AnimatePresence mode="wait">
        {body && (
          <motion.div key={live.wallet + String(live.joined)} className="live-card" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.45, ease: EASE_OUT }}>
            {body}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {live.txInFlight && (
          <motion.p className="live-tx mono" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <span className="live-spin" /> {live.txLabel ?? 'Working on a transaction…'}
          </motion.p>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {live.joined && owed > 0 && !live.txInFlight && (
          <motion.div className="live-owed" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.45, ease: EASE_OUT }}>
            <p>
              {live.pending.confirm > 0
                ? 'Someone answered your half. Record it to see if it fits.'
                : `${live.pending.respond} new half${live.pending.respond === 1 ? '' : 'ves'} for you to answer, so a match can land.`}
            </p>
            <button className="btn solid" onClick={sync}>
              {live.pending.confirm > 0 ? 'Record it' : 'Answer'} <span className="arrow">→</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {(err || live.error) && <p className="live-err mono">{err || live.error}</p>}
    </section>
  );
}
