import { useRef, useState } from 'react';
import type { Engine } from './engine/types';
import { download } from './LivePanel';

// Signing out of, and back into, a Live seat. There is no account: the seat is a key kept in this
// browser. Signing out removes it (after offering the backup); restoring a backup brings it back.

/** A key backup is a few hundred bytes; anything big is not one. */
const BACKUP_MAX = 64 * 1024;

export function RestoreKey({ engine, label = 'Restore from a backup' }: { engine: Engine | null; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!engine?.importIdentity) return null;

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    setMsg(null);
    try {
      if (f.size > BACKUP_MAX) throw new Error('That file isn’t a Cleave key backup.');
      const r = await engine.importIdentity!(await f.text());
      setMsg(
        r.joined
          ? { ok: true, text: `Welcome back${r.handle ? `, @${r.handle}` : ''}.` }
          : { ok: false, text: 'Restored, but that key isn’t in this room yet. You can join with it.' },
      );
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <span className="restore">
      <button type="button" className="btn sm" onClick={() => input.current?.click()} disabled={busy}>
        {busy ? (
          <>
            <span className="spin" /> Restoring…
          </>
        ) : (
          label
        )}
      </button>
      <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => void pick(e.target.files?.[0])} />
      {msg && (
        <span className={`restore-msg${msg.ok ? '' : ' is-bad'}`} role={msg.ok ? 'status' : 'alert'}>
          {msg.text}
        </span>
      )}
    </span>
  );
}

export function SignOut({ engine, handle, onSignedOut }: { engine: Engine | null; handle?: string; onSignedOut: () => void }) {
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!engine?.signOut) return null;

  const run = async (backup: boolean) => {
    setBusy(true);
    setErr('');
    try {
      if (backup && engine.exportIdentity) download(`cleave-key-${handle ?? 'member'}.json`, engine.exportIdentity());
      await engine.signOut!();
      onSignedOut();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  if (!ask)
    return (
      <button type="button" className="btn sm" onClick={() => setAsk(true)}>
        Sign out
      </button>
    );

  return (
    <div className="signout" role="group" aria-labelledby="signout-t">
      <p className="signout-t" id="signout-t">
        Sign out of this browser?
      </p>
      <p className="signout-d">
        This removes your key, your seals and your note drafts from this browser. Your profile stays in the room. You can come back as{' '}
        <span data-seal>@{handle}</span> only with your key backup.
      </p>
      <div className="signout-row">
        <button type="button" className="btn solid sm" onClick={() => void run(true)} disabled={busy} autoFocus>
          {busy ? (
            <>
              <span className="spin" /> Signing out…
            </>
          ) : (
            'Back up and sign out'
          )}
        </button>
        <button type="button" className="btn sm" onClick={() => setAsk(false)} disabled={busy}>
          Cancel
        </button>
      </div>
      <button type="button" className="signout-skip" onClick={() => void run(false)} disabled={busy}>
        I already have a backup. Sign out without a new one.
      </button>
      {err && (
        <p className="signout-err" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}
