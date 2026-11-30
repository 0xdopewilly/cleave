import { memo, useDeferredValue, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Arrow } from '../components/Brand';
import { EASE_OUT } from '../lib/motion';
import { useChainView } from '../lib/chain';
import { HalfGlyph, OpenToChips } from './bits';
import { RowWho } from './ProfileForm';
import { profileOf } from './profileKit';
import { aboutHit, DirTools, n, NO_FILTER, useDirFilter, useSettled, type DirFilter, type Entry } from './DirSearch';
import type { DirectoryRow } from './engine/types';

// The Members list: search, chips and rows. It keeps its own filter state, so a keystroke re-renders this list and
// nothing else in the app. The list is filtered on a deferred copy of the filter (typing stays responsive while a
// long room renders), shows 60 rows at a time, and each row re-renders only when what it shows changes.

const PAGE = 60;

interface RowProps {
  r: DirectoryRow;
  i: number;
  /** Animate in: only the first screen of an unfiltered list does. */
  animate: boolean;
  /** The list was on screen before: rows that come back as a search widens arrive quicker. */
  quick: boolean;
  words: readonly string[];
  entry: Entry | undefined;
  /** "Sealed by you" is on. Kept for the row's memo: the rows' public lines stay public, only their status is sealed. */
  sealedView: boolean;
  /** Chain view: every row's status cell is the same hatched bar, so no row stands out as one you sealed for. */
  chain: boolean;
  joined: boolean;
  busy: boolean;
  noSlots: boolean;
  onOpen: (h: string) => void;
  onSeal: (r: DirectoryRow) => void;
  onOpenPair: (h: string) => void;
}

const DirRow = memo(
  function DirRow({ r, i, animate, quick, words, entry, chain, joined, busy, noSlots, onOpen, onSeal, onOpenPair }: RowProps) {
    const prof = profileOf(r.profile);
    const hit = aboutHit(prof.about, entry, words);
    return (
      <motion.div
        className={`dir-row${r.isYou ? ' is-you' : ''}${r.mutual ? ' is-mutual' : ''}`}
        data-i={i}
        initial={animate ? { opacity: 0, clipPath: 'inset(0 0 100% 0)' } : false}
        animate={{ opacity: 1, clipPath: 'inset(0 0 0% 0)' }}
        transition={{ delay: Math.min(i, 10) * (quick ? 0.015 : 0.035), duration: quick ? 0.35 : 0.5, ease: EASE_OUT }}
        onClick={() => onOpen(r.handle)}
      >
        <button type="button" className="dir-open" aria-label={`Open @${r.handle}’s profile`} onClick={(e) => (e.stopPropagation(), onOpen(r.handle))}>
          <RowWho
            handle={r.handle}
            headline={prof.headline}
            you={r.isYou}
            mutual={r.mutual}
            hint={
              hit && (
                <>
                  {hit.pre}
                  <mark>{hit.hit}</mark>
                  {hit.post}
                </>
              )
            }
          />
        </button>
        <span className="dir-ot">
          <OpenToChips keys={prof.openTo} max={2} />
        </span>
        <span className="mono dir-key">{r.fp}</span>
        <span className="dir-act" onClick={(e) => e.stopPropagation()}>
          <AnimatePresence mode="popLayout" initial={false}>
            {chain ? (
              // The ledger can't tell a row you sealed for from any other, so chain view can't either: one identical
              // hatched cell on every row (yours too), and no Seal buttons whose absence would point at the rest.
              <span key="c" className="status-pill dir-veil" data-seal title="Not on the ledger">
                <span className="sr-only">Not on the ledger</span>
                <span aria-hidden>
                  <HalfGlyph state="half" /> Sealed
                </span>
              </span>
            ) : r.isYou ? null : r.mutual ? (
              // Handles and profiles are public; your seal and a match are not, so chain view hatches the status.
              <motion.button key="m" className="status-pill is-mutual" data-seal onClick={() => onOpenPair(r.handle)} initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 520, damping: 24 }}>
                <HalfGlyph state="mutual" /> Mutual
              </motion.button>
            ) : r.youSealed ? (
              <motion.button key="s" className="status-pill" data-seal title="You sealed a half. Only this device can see it." onClick={() => onOpen(r.handle)} initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.8, opacity: 0 }} transition={{ type: 'spring', stiffness: 520, damping: 30 }}>
                <HalfGlyph state="half" /> Sealed
              </motion.button>
            ) : !joined ? null : (
              <motion.button
                key="b"
                className="btn sm dir-seal"
                onClick={() => onSeal(r)}
                disabled={busy || noSlots}
                title={noSlots ? 'All eight of your halves are sealed.' : undefined}
                aria-label={noSlots ? `Seal for @${r.handle}: no halves left` : `Seal a half for @${r.handle}`}
                exit={{ scale: 0.8, opacity: 0 }}
              >
                Seal <Arrow />
              </motion.button>
            )}
          </AnimatePresence>
        </span>
      </motion.div>
    );
  },
  // Rows are rebuilt on every engine update; compare what a row shows. `entry` is cached by handle and profile text.
  (a, b) =>
    a.entry === b.entry &&
    a.r.fp === b.r.fp &&
    a.r.youSealed === b.r.youSealed &&
    a.r.mutual === b.r.mutual &&
    a.r.isYou === b.r.isYou &&
    a.words === b.words &&
    a.sealedView === b.sealedView &&
    a.chain === b.chain &&
    a.joined === b.joined &&
    a.busy === b.busy &&
    a.noSlots === b.noSlots &&
    a.onOpen === b.onOpen &&
    a.onSeal === b.onSeal &&
    a.onOpenPair === b.onOpenPair,
);

export const Directory = memo(function Directory({
  people,
  total,
  hiddenSeats = 0,
  ready,
  readError,
  isLive,
  joined,
  busy,
  noSlots,
  keyHint,
  initial,
  onSettle,
  onOpen,
  onSeal,
  onOpenPair,
}: {
  people: DirectoryRow[];
  /** Members on the chain: the headline count. The list can be shorter by the test seats it leaves out. */
  total?: number;
  hiddenSeats?: number;
  ready: boolean;
  readError?: string;
  isLive: boolean;
  joined: boolean;
  busy: boolean;
  noSlots: boolean;
  /** Show the "/" key hint (a keyboard is likely). */
  keyHint: boolean;
  /** The filter to start from: the URL's ?q=, or what was on screen before you left the Room page. */
  initial: DirFilter;
  /** The filter once it settles, for the URL and for coming back. */
  onSettle: (f: DirFilter) => void;
  onOpen: (h: string) => void;
  onSeal: (r: DirectoryRow) => void;
  onOpenPair: (h: string) => void;
}) {
  const [filter, setFilter] = useState<DirFilter>(initial);
  // Chain view hides who you sealed for, so "Sealed by you" goes with it: the chip, its count, and the filter if it
  // was on (cleared, so turning chain view off doesn't bring back a list of exactly the people you sealed for).
  const chain = useChainView().on;
  const unsealed = chain && filter.mine;
  useEffect(() => {
    if (unsealed) setFilter((f) => ({ ...f, mine: false }));
  }, [unsealed]);
  const shown = unsealed ? { ...filter, mine: false } : filter;
  const deferred = useDeferredValue(shown);
  const found = useDirFilter(people, deferred);
  const searchRef = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLElement>(null);

  // The app hears about the filter once it settles, and once more on the way out, so nothing typed is lost.
  const settled = useSettled(filter);
  const report = useRef({ onSettle, filter });
  report.current = { onSettle, filter };
  useEffect(() => report.current.onSettle(settled), [settled]);
  useEffect(() => () => report.current.onSettle(report.current.filter), []);

  // "/" jumps to the search, unless you're typing or a sheet is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('[role="dialog"]') || !searchRef.current) return;
      e.preventDefault();
      searchRef.current.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // 60 rows at a time; a new filter starts again from the top.
  const fkey = `${deferred.query}\u0000${found.tags.join(',')}\u0000${deferred.mine}`;
  const [more, setMore] = useState({ key: fkey, n: PAGE });
  if (more.key !== fkey) setMore({ key: fkey, n: PAGE });
  const limit = more.key === fkey ? more.n : PAGE;
  const visible = found.rows.length > limit ? found.rows.slice(0, limit) : found.rows;
  const left = found.rows.length - visible.length;
  const showMore = () => {
    const from = visible.length;
    setMore({ key: fkey, n: limit + PAGE });
    // Focus moves to the first new row, without moving the page.
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`.dir-row[data-i="${from}"] .dir-open`)?.focus({ preventScroll: true }));
  };

  const painted = useRef(false);
  useEffect(() => {
    if (ready && visible.length) painted.current = true;
  });

  const q = deferred.query.trim();
  const both = found.words.length > 0 && (found.tags.length > 0 || deferred.mine);

  return (
    <section ref={box} className={`card dir${deferred.mine ? ' is-mine-only' : ''}`} aria-label="Members">
      <div className="card-head dir-top">
        <h2 className="h3">Members</h2>
        <span className="label">
          {ready ? (
            <>
              {n(total ?? people.length)} members
              {hiddenSeats > 0 && (
                <span className="dim">
                  {' '}
                  · {n(people.length)} shown, {hiddenSeats} test seat{hiddenSeats === 1 ? '' : 's'} hidden
                </span>
              )}
            </>
          ) : readError ? (
            'unavailable'
          ) : (
            'loading'
          )}
        </span>
      </div>
      {ready && joined && noSlots && (
        <p className="dir-noslots" role="status">
          All eight of your halves are sealed, so the Seal buttons are off. A half is spent for good: that is what keeps seals scarce and honest.
        </p>
      )}
      {ready && people.length > 0 && (
        <DirTools
          filter={shown}
          onChange={setFilter}
          options={found.options}
          tags={found.tags}
          mineCount={found.mineCount}
          showMine={!chain && joined && (found.mineCount > 0 || filter.mine)}
          shown={found.rows.length}
          total={people.length}
          active={found.active}
          inputRef={searchRef}
          hint={keyHint}
        />
      )}
      <div className="dir-head label">
        <span>Member</span>
        <span className="dir-ot-h">Open to</span>
        <span className="dir-key">Key</span>
        <span />
      </div>
      {!ready && (
        <div className="dir-loading">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="dir-skel" style={{ animationDelay: `${i * 90}ms` }}>
              <i />
              <b />
              <b />
            </div>
          ))}
          <p className="mono dir-loading-t">
            {readError ? (
              'Couldn’t read the room'
            ) : (
              <>
                <span className="spin" /> {isLive ? 'Reading the room from Midnight Preview…' : 'Deploying the contract in this tab…'}
              </>
            )}
          </p>
        </div>
      )}
      {ready && found.active && found.rows.length === 0 && (
        <div className="dir-empty">
          <p className="dir-empty-t">{found.words.length ? `No members match “${q}”${both ? ' with these filters' : ''}.` : 'No members match these filters.'}</p>
          <p className="dir-empty-d">Search looks at handles, headlines, the about line and what people are open to.</p>
          <div className="dir-empty-acts">
            {found.words.length ? (
              <button type="button" className="btn sm" onClick={() => (setFilter({ ...filter, query: '' }), searchRef.current?.focus())}>
                Clear search
              </button>
            ) : (
              <button type="button" className="btn sm" onClick={() => setFilter(NO_FILTER)}>
                Clear filters
              </button>
            )}
            {both && (
              <button type="button" className="btn sm ghost" onClick={() => (setFilter(NO_FILTER), searchRef.current?.focus())}>
                Clear all
              </button>
            )}
          </div>
        </div>
      )}
      {visible.map((r, i) => (
        <DirRow
          key={r.handle}
          r={r}
          i={i}
          animate={!found.active && i <= 12}
          quick={painted.current}
          words={found.words}
          entry={found.index.get(r.handle)}
          sealedView={deferred.mine}
          chain={chain}
          joined={joined}
          busy={busy}
          noSlots={noSlots}
          onOpen={onOpen}
          onSeal={onSeal}
          onOpenPair={onOpenPair}
        />
      ))}
      {left > 0 && (
        <div className="dir-more">
          <button type="button" className="btn sm ghost" onClick={showMore}>
            {left > PAGE ? `Show ${PAGE} more · ${n(left)} left` : `Show ${left} more`}
          </button>
        </div>
      )}
      <p className="dir-legend">
        <span>
          <HalfGlyph state="half" /> you sealed a half · only this device knows
        </span>
        <span>
          <HalfGlyph state="mutual" /> mutual
        </span>
        <span className="dir-legend-r">Handles and profiles are public. Your seals are not.</span>
      </p>
    </section>
  );
});
