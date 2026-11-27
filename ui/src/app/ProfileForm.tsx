import { useEffect, useId, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { EASE_OUT } from '../lib/motion';
import { Arrow } from '../components/Brand';
import { Avatar, ByteCount, DemoTag, OpenToChips, ProfileCard, ProfileLink, YouTag } from './bits';
import { bytes, LIMITS, OPEN_TO, profileHref, profileProblems, profileOf, type OpenTo, type Profile } from './profileKit';
import type { Engine, EngineView } from './engine/types';
import { TxStage } from './Since';

// Your public profile: what the room sees before deciding whether to seal for you.
// It is stored on chain in 256 bytes, so every field counts UTF-8 bytes, not letters.

/** Problems that block saving, including the one rule the chain doesn't enforce: a headline. */
export function profileBlockers(p: Profile): string[] {
  const out = profileProblems(p);
  if (!p.headline.trim()) out.unshift('Add a headline so people know who you are.');
  return out;
}

export function ProfileForm({ value, onChange, autoFocus }: { value: Profile; onChange: (p: Profile) => void; autoFocus?: boolean }) {
  const id = useId();
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => onChange({ ...value, [k]: v });
  const toggle = (k: OpenTo) => set('openTo', value.openTo.includes(k) ? value.openTo.filter((x) => x !== k) : [...value.openTo, k]);
  const n = { headline: bytes(value.headline), about: bytes(value.about), link: bytes(value.link) };
  const linkIsText = value.link.trim() !== '' && !profileHref(value.link);

  return (
    <div className="pform">
      <label className={`fld${n.headline > LIMITS.headline ? ' is-bad' : ''}`} htmlFor={`${id}-h`}>
        <span className="fld-top">
          <span className="fld-l">Headline</span>
          <ByteCount n={n.headline} max={LIMITS.headline} />
        </span>
        <input
          id={`${id}-h`}
          className="fld-in"
          value={value.headline}
          onChange={(e) => set('headline', e.target.value)}
          placeholder="Staff engineer · ZK circuits"
          autoFocus={autoFocus}
          autoComplete="off"
        />
        <span className="fld-hint">What you do, in one line. The room sees it next to your handle.</span>
      </label>

      <div className="fld ot-pick" role="group" aria-labelledby={`${id}-o`}>
        <span className="fld-top">
          <span className="fld-l" id={`${id}-o`}>
            Open to <span className="dim">· pick any</span>
          </span>
          <span className="bytes mono">{value.openTo.length} picked</span>
        </span>
        <div className="ot-pick-row">
          {OPEN_TO.map((o) => {
            const on = value.openTo.includes(o.key);
            return (
              <button key={o.key} type="button" className={`ot-toggle${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => toggle(o.key)}>
                <span className="ot-tick" aria-hidden>
                  <svg viewBox="0 0 12 12" width="10" height="10">
                    <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                {o.label}
              </button>
            );
          })}
        </div>
        <span className="fld-hint">About you in general, never about one person. Rows in the room show the first two.</span>
      </div>

      <label className={`fld${n.about > LIMITS.about ? ' is-bad' : ''}`} htmlFor={`${id}-a`}>
        <span className="fld-top">
          <span className="fld-l">
            About <span className="dim">· optional</span>
          </span>
          <ByteCount n={n.about} max={LIMITS.about} />
        </span>
        <textarea id={`${id}-a`} className="fld-in fld-area" rows={3} value={value.about} onChange={(e) => set('about', e.target.value)} placeholder="What you’re working on, or looking for." />
      </label>

      <label className={`fld${n.link > LIMITS.link ? ' is-bad' : ''}`} htmlFor={`${id}-l`}>
        <span className="fld-top">
          <span className="fld-l">
            Link <span className="dim">· optional</span>
          </span>
          <ByteCount n={n.link} max={LIMITS.link} />
        </span>
        <input
          id={`${id}-l`}
          className="fld-in mono-in"
          value={value.link}
          onChange={(e) => set('link', e.target.value)}
          placeholder="github.com/you"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          inputMode="url"
        />
        <span className="fld-hint">{linkIsText ? 'Not a web address, so it will show as plain text.' : 'A site, a GitHub or an X profile. Opens in a new tab.'}</span>
      </label>
    </div>
  );
}

/** "How the room sees you": your directory row, then the profile someone opens from it. */
export function ProfilePreview({ handle, profile }: { handle: string; profile: Profile }) {
  const h = handle || 'you';
  return (
    <div className="pprev" aria-label="How the room sees you">
      <span className="label">How the room sees you</span>
      <div className="pprev-row">
        <Avatar handle={h} />
        <span className="pprev-t">
          <span className="pprev-h">
            <span data-seal>@{h}</span>
            <YouTag />
          </span>
          <span className={`pprev-l${profile.headline.trim() ? '' : ' is-empty'}`}>{profile.headline.trim() || 'Your headline'}</span>
        </span>
        <OpenToChips keys={profile.openTo} max={2} className="pprev-chips" />
      </div>
      <AnimatePresence initial={false}>
        {(profile.about.trim() || profile.link.trim()) && (
          <motion.div
            className="pprev-more"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.35, ease: EASE_OUT }}
          >
            <div className="pprev-more-in">
              {profile.about.trim() && <p className="pf-about">{profile.about}</p>}
              <ProfileLink link={profile.link} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The Seat page's "Your profile" card: read it, or edit it and save it on chain. */
export function SeatProfile({
  engine,
  view,
  fp,
  openEdit = false,
  onEditOpened,
}: {
  engine: Engine | null;
  view: EngineView;
  fp?: string;
  /** Open the editor on arrival (from "Edit your profile" elsewhere). */
  openEdit?: boolean;
  onEditOpened?: () => void;
}) {
  const me = view.directory.find((d) => d.isYou);
  const current = profileOf(view.myProfile ?? me?.profile);
  const [draft, setDraft] = useState<Profile | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState(false);
  const live = view.live;
  const isLive = view.mode === 'live';
  const txBusy = isLive && !!live?.txInFlight;
  const blockers = draft ? profileBlockers(draft) : [];
  const unchanged = !!draft && JSON.stringify(draft) === JSON.stringify(current);

  useEffect(() => {
    if (!openEdit) return;
    setDraft((d) => d ?? current);
    onEditOpened?.();
    // Only when asked to, not when the profile changes underneath.
  }, [openEdit]);

  const save = async () => {
    if (!engine || !draft || blockers.length || saving) return;
    setErr('');
    setSaving(true);
    try {
      await engine.setProfile({ ...draft, headline: draft.headline.trim(), about: draft.about.trim(), link: draft.link.trim() });
      setDraft(null);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2400);
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="card seat-prof seat-span" aria-label="Your profile">
      <div className="card-head">
        <span className="label">Your profile</span>
        <span className="seat-prof-r">
          <AnimatePresence>
            {saved && (
              <motion.span className="label seat-saved" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                Saved{isLive ? ' on chain' : ''}
              </motion.span>
            )}
          </AnimatePresence>
          <span className="label dim">public</span>
        </span>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        {draft ? (
          <motion.div key="edit" className="seat-prof-edit" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.3, ease: EASE_OUT }}>
            <ProfileForm value={draft} onChange={setDraft} autoFocus />
            <div className="seat-prof-side">
              <ProfilePreview handle={view.me} profile={draft} />
              {blockers.length > 0 && draft.headline.trim() !== '' && <p className="fld-err">{blockers.join(' ')}</p>}
              {(saving || txBusy) && isLive && <TxStage stage={live?.txStage ?? 'Preparing the transaction'} since={live?.txSince} />}
              {err && <p className="fld-err mono">{err}</p>}
              <div className="seat-prof-acts">
                <button className="btn solid sm" onClick={save} disabled={!engine || blockers.length > 0 || unchanged || saving || txBusy || view.busy}>
                  {saving ? (
                    <>
                      <span className="spin" /> Saving…
                    </>
                  ) : (
                    <>Save profile</>
                  )}
                </button>
                <button className="btn sm ghost" onClick={() => (setDraft(null), setErr(''))} disabled={saving}>
                  Cancel
                </button>
              </div>
              <p className="seat-prof-note">{isLive ? 'Saving is one Lace transaction. Everyone in the room sees the new profile.' : 'Everyone in the room sees the new profile right away.'}</p>
            </div>
          </motion.div>
        ) : (
          <motion.div key="view" className="seat-prof-view" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.3, ease: EASE_OUT }}>
            <ProfileCard handle={view.me} profile={current} fp={fp} you />
            <div className="seat-prof-acts">
              <button className="btn sm" onClick={() => setDraft(current)} disabled={!engine || !view.ready || txBusy}>
                Edit profile <Arrow />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

/** The directory row's identity cell, also used by the Matches lists. */
export function RowWho({
  handle,
  headline,
  you,
  mutual,
  size = 34,
  hint,
  sealed = false,
}: {
  handle: string;
  headline: string;
  you?: boolean;
  mutual?: boolean;
  size?: number;
  /** A line under the headline: why a search found this member. */
  hint?: React.ReactNode;
  /** Seal the public lines too (chain view): when the list is "who you sealed for", a headline names them. */
  sealed?: boolean;
}) {
  const seal = sealed ? '' : undefined;
  return (
    <span className="dir-who">
      <Avatar handle={handle} mutual={mutual} size={size} />
      <span className="dir-who-t">
        <span className="dir-handle">
          <span data-seal>@{handle}</span>
          {you && <YouTag />}
          <DemoTag handle={handle} />
        </span>
        <span className={`dir-line${headline.trim() ? '' : ' is-empty'}`} data-seal={seal}>
          {headline.trim() || 'No headline yet'}
        </span>
        {hint && (
          <span className="dir-hit" data-seal={seal}>
            {hint}
          </span>
        )}
      </span>
    </span>
  );
}
