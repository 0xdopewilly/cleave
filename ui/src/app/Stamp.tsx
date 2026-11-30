import { Fragment, useCallback, useEffect, useId, useRef, useState } from 'react';
import { MidName } from './MidName';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { EASE_OUT } from '../lib/motion';
import { clock } from '../lib/time';
import { HoldToStamp } from './HoldToStamp';
import { FileBadge } from './NoteComposer';
import { Sheet, SheetHead } from './Sheet';
import { TxStage } from './Since';
import type { Attachment, Engine, EngineView, FileRef, SealStage, StampMark, StampStatus } from './engine/types';
import './stamp.css';

// Stamps on file cards: an opt-in record on chain that a member of a match stamped a file with this SHA-256 for the
// pair. Messages are deniable by design; a stamp is the opposite, and only on request. It says who stamped which file
// for the pair, and when; it does not say the file was sent or received. Only the other member can check one: they
// hash their copy of the file on their device and look for the stamp's index, which only the pair can work out. The
// line under a card says who stamped the file once this device has its bytes (opened, sent, or stamped from here).
// Nobody stamped it: no line at all.

// ---------- files this tab already holds ----------

/**
 * Files this tab opened, sent or stamped, by mode, seat, pair and ref. Memory only, never storage: a card that comes
 * back shows its stamp line again, and opening it doesn't fetch the file a second time. The oldest go first.
 */
const kept = new Map<string, Attachment>();
const KEEP_MAX = 24;

export const keptKey = (mode: EngineView['mode'], me: string, them: string, ref: string) => `${mode}\u0000${me}\u0000${them}\u0000${ref}`;

const keptListeners = new Set<(key: string) => void>();

export function keepFile(key: string, a: Attachment) {
  kept.delete(key);
  kept.set(key, a);
  while (kept.size > KEEP_MAX) kept.delete(kept.keys().next().value!);
  keptListeners.forEach((f) => f(key));
}

export const keptFile = (key: string): Attachment | undefined => kept.get(key);

/** Calls `f` with the key of every file kept from now on (a card can mount before its file is kept). */
export function onKept(f: (key: string) => void): () => void {
  keptListeners.add(f);
  return () => void keptListeners.delete(f);
}

/** Whether file cards carry stamps here: the room takes them and this engine can make and read them. */
export const stampsOn = (engine: Engine | null, view?: EngineView): boolean => !!view?.stampLive && !!engine?.stampFile && !!engine.stampStatus;

// ---------- formatting ----------

/** Blocks are written "#1,204,318" everywhere in the app. */
const blockText = (n: number) => `block #${n.toLocaleString('en-US')}`;

/** "27 Nov, 4:10 AM": the date, then the time as the thread's turn headers write it. */
function whenText(at: number, now = Date.now()): string {
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return `${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(at)}, ${clock(at)}`;
}

/** ["block #1,204,318", "27 Nov, 4:10 AM"], as much of it as is known. */
const markParts = (m?: StampMark): string[] => [m?.block ? blockText(m.block) : '', m?.at ? whenText(m.at) : ''].filter(Boolean);

/** The parts of a dateline, each kept on one line: it may wrap between them, never inside a date. */
function Dateline({ who, parts, cap = false }: { who?: React.ReactNode; parts: string[]; cap?: boolean }) {
  const all: React.ReactNode[] = [...(who ? [who] : []), ...parts.map((p, i) => (cap && i === 0 && !who ? p.replace(/^b/, 'B') : p))];
  return (
    <>
      {/* The space after each " ·" is outside the nowrap span: that is where the row may wrap. */}
      {all.map((p, i) => (
        <Fragment key={i}>
          <span className="stamp-nb">
            {p}
            {i < all.length - 1 ? ' ·' : ''}
          </span>
          {i < all.length - 1 ? ' ' : ''}
        </Fragment>
      ))}
    </>
  );
}

const shortDigest = (hex: string) => `${hex.slice(0, 4)}…${hex.slice(-4)}`;

// ---------- glyphs ----------

/** A ring with a check: a stamp found on chain. */
function SealCheck() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" className="stamp-seal" aria-hidden>
      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="M5.1 8.2 7.1 10.1 10.9 6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The same ring, empty: a stamp you could leave. */
function Ring() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

// ---------- the line under a file card ----------

/**
 * Under a sealed file: its fine print, who stamped it (once this device holds the file) and the stamp action, on the
 * fine print's row. Where the room takes no stamps, just the fine print. `att` is the file once opened; `ensure`
 * opens it when the action needs its bytes.
 */
export function Stamp({
  engine,
  view,
  them,
  whose,
  file,
  name,
  fine,
  att,
  ensure,
}: {
  engine: Engine | null;
  view: EngineView;
  them: string;
  whose: 'mine' | 'theirs';
  file: FileRef;
  /** The file's name, when this device knows it (a received file's name is inside the sealed file). */
  name?: string;
  /** The card's fine print ("Encrypted for the two of you."), which the action shares a row with. */
  fine?: string;
  att?: Attachment;
  ensure: () => Promise<Attachment>;
}) {
  const on = stampsOn(engine, view);
  const [st, setSt] = useState<StampStatus | null>(null);
  const [nonce, setNonce] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [finding, setFinding] = useState<'idle' | 'busy' | 'none' | 'error'>('idle');
  const line = useRef<HTMLParagraphElement>(null);
  const costId = useId();
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Re-read as the ledger moves: the other side may stamp at any time. No request: the engine reads its last snapshot.
  const tick = `${view.block}:${view.feed[0]?.id ?? 0}`;
  useEffect(() => {
    // Without the file's bytes there is nothing to check: no line, rather than one about another file.
    if (!on || !att || !engine?.stampStatus) return setSt(null);
    let live = true;
    engine.stampStatus(them, att).then(
      (s) => live && setSt(s),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [on, engine, them, att, tick, nonce]);

  const refresh = useCallback(() => setNonce((n) => n + 1), []);

  const find = async () => {
    if (!engine?.findStampBlock || !att || !st || finding === 'busy') return;
    setFinding('busy');
    try {
      let found = false;
      if (st.mine && !st.mine.block) found = !!(await engine.findStampBlock(them, att, 'me')) || found;
      if (st.theirs && !st.theirs.block) found = !!(await engine.findStampBlock(them, att, 'them')) || found;
      if (!alive.current) return;
      setFinding(found ? 'idle' : 'none');
      refresh();
    } catch {
      if (alive.current) setFinding('error');
    }
  };

  if (!on) return fine ? <p className="att-fine">{fine}</p> : null;

  const mine = st?.mine;
  const theirs = st?.theirs;
  const any = !!mine || !!theirs;
  const both = !!mine && !!theirs;
  const missingBlock = (mine && !mine.block) || (theirs && !theirs.block);
  const single = both ? undefined : (mine ?? theirs);
  const canFind = any && !!missingBlock && !!engine?.findStampBlock;
  // Both stamped: one row each, earliest first; a stamp whose block isn't known yet goes last.
  const rows = both
    ? [
        { k: 'them', who: <span data-seal>@{them}</span>, m: theirs },
        { k: 'you', who: 'you', m: mine },
      ]
        .filter((r) => markParts(r.m).length > 0)
        .sort((a, b) => (a.m?.block ?? Infinity) - (b.m?.block ?? Infinity))
    : [];
  const fileWord = name ?? (whose === 'mine' ? 'your file' : 'this file');
  // The other member stamped it and you haven't: the action adds yours, rather than repeating the line beside it.
  const adding = !!theirs && !mine;

  return (
    <div className="stamp">
      {fine && <p className="att-fine">{fine}</p>}
      <p className={`stamp-line${any ? ' is-on' : ''}${both ? ' is-both' : ''}`} role="status" ref={line} tabIndex={-1}>
        {any && (
          <>
            <SealCheck />
            {/* Who on the first line, where and when in mono below. The separators are for screen readers. */}
            <span className="stamp-t">
              <span className="stamp-by">
                Stamped on chain by{' '}
                {both ? (
                  <>
                    you and <span data-seal>@{them}</span>
                  </>
                ) : mine ? (
                  'you'
                ) : (
                  <span data-seal>@{them}</span>
                )}
              </span>
              {single && markParts(single).length > 0 && (
                <span className="stamp-meta mono">
                  <span className="stamp-sep"> · </span>
                  <Dateline parts={markParts(single)} />
                </span>
              )}
              {rows.map((r) => (
                <span key={r.k} className="stamp-meta mono">
                  <span className="stamp-sep"> · </span>
                  <Dateline who={r.who} parts={markParts(r.m)} />
                </span>
              ))}
              {canFind && (
                <span className="stamp-meta stamp-find-w">
                  <span className="stamp-sep"> · </span>
                  {finding === 'busy' ? (
                    <span className="stamp-finding mono">
                      <span className="spin" /> Asking the indexer…
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="stamp-find"
                      onClick={() => void find()}
                      aria-describedby={costId}
                      title="Asks the public indexer for the block. The indexer then learns which match you are checking."
                    >
                      {finding === 'none' ? 'Not on the indexer yet. Try again' : finding === 'error' ? 'Indexer unreachable. Try again' : 'Ask the indexer for the block'}
                    </button>
                  )}
                  {/* The cost, in plain sight: touch screens never show a title. */}
                  <span id={costId} className="stamp-find-cost mono">
                    It then learns which match you are checking.
                  </span>
                </span>
              )}
            </span>
          </>
        )}
      </p>
      {!mine && (
        <button
          type="button"
          className="stamp-act"
          onClick={() => setSheet(true)}
          disabled={!engine}
          aria-label={adding ? `Add your stamp to ${fileWord}` : `Stamp ${fileWord} on chain`}
          aria-haspopup="dialog"
        >
          <Ring />
          {adding ? 'Add your stamp' : 'Stamp on chain'}
        </button>
      )}
      {/* On the body: a file card sits inside the thread's stacking contexts, which later turns would paint over. */}
      {createPortal(
        <StampSheet
          open={sheet}
          engine={engine}
          view={view}
          them={them}
          whose={whose}
          file={file}
          name={name}
          ensure={ensure}
          onStatus={(s) => alive.current && setSt(s)}
          onClose={(stamped) => {
            setSheet(false);
            // The action is gone once you stamped: the line that now says so takes focus instead.
            if (stamped) requestAnimationFrame(() => line.current?.focus({ preventScroll: true }));
          }}
        />,
        document.body,
      )}
    </div>
  );
}

export { MidName };

// ---------- the confirm sheet ----------

type Phase = 'hash' | 'ready' | 'prove' | 'submit' | 'filed' | 'done' | 'error';
const WORK: Phase[] = ['prove', 'submit', 'filed'];
const ALREADY = 'You already stamped this file.';

function StampSheet({
  open,
  engine,
  view,
  them,
  whose,
  file,
  name,
  ensure,
  onStatus,
  onClose,
}: {
  open: boolean;
  engine: Engine | null;
  view: EngineView;
  them: string;
  whose: 'mine' | 'theirs';
  file: FileRef;
  name?: string;
  ensure: () => Promise<Attachment>;
  onStatus: (s: StampStatus) => void;
  onClose: (stamped: boolean) => void;
}) {
  const live = view.mode === 'live';
  const [phase, setPhase] = useState<Phase>('hash');
  const [err, setErr] = useState('');
  const [att, setAtt] = useState<Attachment | undefined>();
  const [digest, setDigest] = useState('');
  const [mark, setMark] = useState<StampMark | undefined>();
  // Opened on a file you had already stamped (this device didn't know it until it hashed the file).
  const [already, setAlready] = useState(false);
  const run = useRef(0);
  // The stages take focus when they appear: the hold button that had it is gone, and on a phone this scrolls them into view.
  const stagesRef = useCallback((el: HTMLOListElement | null) => el?.focus(), []);

  // Each opening hashes the file afresh (opening it first if this device doesn't hold it yet).
  useEffect(() => {
    if (!open) return;
    const id = ++run.current;
    setPhase('hash');
    setErr('');
    setMark(undefined);
    setDigest('');
    setAlready(false);
    void (async () => {
      try {
        const a = await ensure();
        if (id !== run.current) return;
        setAtt(a);
        const s = await engine!.stampStatus!(them, a);
        if (id !== run.current) return;
        onStatus(s);
        setDigest(s.digestHex);
        if (s.mine) {
          setMark(s.mine);
          setAlready(true);
          setPhase('done');
        } else setPhase('ready');
      } catch (e) {
        if (id !== run.current) return;
        setErr(e instanceof Error ? e.message : String(e));
        setPhase('error');
      }
    })();
    return () => {
      run.current++;
    };
    // Only when the sheet opens: not on every engine update.
  }, [open]);

  const working = WORK.includes(phase);
  const stageIdx = WORK.indexOf(phase);
  const wallet = view.live?.wallet;
  // Live without a connected Lace: the sheet connects it in place, rather than sending the person to look for the panel.
  const canConnect = live && (wallet === 'disconnected' || wallet === 'error' || wallet === 'connecting') && !!engine?.connect;
  const blocked = !live
    ? ''
    : wallet === 'no-wallet'
      ? 'Stamping needs the Lace wallet'
      : wallet !== 'connected'
        ? 'Connect Lace first'
        : view.live?.txInFlight
          ? 'Wait for the current transaction'
          : '';

  const go = async () => {
    if (!engine?.stampFile || !att || blocked) return;
    const id = run.current;
    setErr('');
    setPhase('prove');
    try {
      const s = await engine.stampFile(them, att, (x: SealStage | string) => {
        if (id === run.current && (x === 'prove' || x === 'submit' || x === 'filed')) setPhase(x);
      });
      if (id !== run.current) return;
      onStatus(s);
      setMark(s.mine);
      setPhase('done');
    } catch (e) {
      if (id !== run.current) return;
      setErr(e instanceof Error ? e.message : String(e));
      setPhase('error');
    }
  };

  const stages: { k: Phase; t: string; d: string }[] = [
    { k: 'prove', t: 'Proving the match', d: 'The file and its hash stay on this device. The match id and the stamp’s index go public.' },
    { k: 'submit', t: live ? 'Sending through Lace' : 'Writing the stamp', d: live ? 'Approve in Lace when its window opens.' : 'Into the in-tab ledger. No wallet, no fee.' },
    { k: 'filed', t: 'On chain', d: 'A fixed marker at an index only the two of you can work out.' },
  ];
  // The engine refused because a stamp landed between the check and the transaction.
  const raced = phase === 'error' && err === ALREADY;
  // Trying again can't help with these.
  const noRetry = raced || /only for matches|doesn’t take stamps|not in the room/i.test(err);
  const dateline = markParts(mark);
  // One place a screen reader hears the steps and the result: the stages themselves only change style.
  const said = working
    ? `${stages[stageIdx]!.t}.`
    : phase === 'done'
      ? `${already ? 'Already stamped.' : 'Stamped.'}${dateline.length ? ` ${dateline.join('. ').replace(/^b/, 'B')}.` : ''} @${them} can check it with their copy of the file.`
      : '';

  return (
    <Sheet open={open} onClose={() => onClose(phase === 'done')} locked={working} label="Stamp this file on chain" className="stamp-sheet">
      <SheetHead
        label={
          <>
            For <span data-seal>@{them}</span>
          </>
        }
        onClose={() => onClose(phase === 'done')}
        locked={working}
      />

      <div className="stamp-head">
        <h3 className="sheet-title">Stamp this file on chain</h3>
        <p className="sheet-sub stamp-lead">
          {live ? 'A record on Midnight' : 'A record on the in-tab ledger'} that you had this exact file, for your match with <span data-seal>@{them}</span>.
        </p>
      </div>

      <dl className="stamp-facts">
        <div>
          <dt className="label">Who can check it</dt>
          <dd>
            Only <span data-seal>@{them}</span>, with their copy of the file. They hash it on their device and look for your stamp.
          </dd>
        </div>
        <div>
          <dt className="label">What the chain shows</dt>
          <dd>Which match, and when. Not which of you, not which file.</dd>
        </div>
        <div>
          <dt className="label">Not deniable</dt>
          <dd>Messages are deniable by design. A stamp is not: only your key could have made it.</dd>
        </div>
      </dl>

      <div className="stamp-file">
        <FileBadge kind={file.kind} />
        <span className="stamp-file-t">
          <MidName name={att?.name ?? name ?? (whose === 'mine' ? 'Your file' : 'Attachment')} />
          <span className="mono">
            {digest ? (
              <>
                SHA-256 <span title={digest}>{shortDigest(digest)}</span>
              </>
            ) : phase === 'error' ? (
              'SHA-256 not computed'
            ) : (
              <>
                <span className="spin" /> Hashing on this device…
              </>
            )}
          </span>
        </span>
      </div>

      <p className="stamp-vh" role="status">
        {said}
      </p>

      <AnimatePresence mode="wait" initial={false}>
        {(phase === 'hash' || phase === 'ready') && (
          <motion.div key="ready" className="sheet-action" exit={{ opacity: 0, transition: { duration: 0.15 } }}>
            {canConnect ? (
              <button type="button" className="btn solid stamp-connect" onClick={() => void engine?.connect?.()} disabled={wallet === 'connecting'}>
                {wallet === 'connecting' ? (
                  <>
                    <span className="spin" /> Connecting…
                  </>
                ) : (
                  'Connect Lace'
                )}
              </button>
            ) : (
              <HoldToStamp label={blocked || 'Hold to stamp'} onStamp={() => void go()} disabled={phase !== 'ready' || !!blocked} />
            )}
            <p className="sheet-note">It stays on chain: neither of you can undo or edit it.</p>
            <p className="sheet-note stamp-cost mono">{live ? 'About 0.3 DUST from your Lace wallet · one approval' : 'Sandbox: no wallet, no fee'}</p>
          </motion.div>
        )}
        {working && (
          <motion.ol
            key="stages"
            ref={stagesRef}
            tabIndex={-1}
            aria-label="Stamping"
            className="sheet-stages"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            {stages.map((s, i) => {
              const cls = i < stageIdx ? 'is-done' : i === stageIdx ? 'is-now' : '';
              return (
                <li key={s.k} className={cls} aria-current={i === stageIdx ? 'step' : undefined}>
                  <span className="sheet-stage-n" aria-hidden>
                    {i < stageIdx ? (
                      <svg viewBox="0 0 12 12" width="12" height="12">
                        <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    ) : i === stageIdx ? (
                      <span className="spin" />
                    ) : (
                      <span className="mono">{i + 1}</span>
                    )}
                  </span>
                  <span>
                    <strong>{s.t}</strong>
                    <span className="sheet-stage-d">{s.d}</span>
                  </span>
                </li>
              );
            })}
            {live && view.live?.txStage && (
              <li className="sheet-live">
                <TxStage stage={view.live.txStage} since={view.live.txSince} />
              </li>
            )}
          </motion.ol>
        )}
        {phase === 'done' && (
          <motion.div
            key="done"
            className="sheet-done stamp-done"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: EASE_OUT }}
          >
            <p className="sheet-done-big">{already ? 'Already stamped.' : 'Stamped.'}</p>
            {dateline.length > 0 && (
              <p className="stamp-done-at mono">
                <Dateline parts={dateline} cap />
              </p>
            )}
            <p className="sheet-done-p">
              <span data-seal>@{them}</span> can check it with their copy of the file.
            </p>
            <button type="button" className="btn solid sm" onClick={() => onClose(true)} autoFocus>
              Done
            </button>
          </motion.div>
        )}
        {phase === 'error' && (
          <motion.div key="err" className="sheet-done stamp-done" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <p className="sheet-done-big">{raced ? 'Already stamped.' : 'Not stamped.'}</p>
            <p className="stamp-err" role="alert">
              {err}
            </p>
            <div className="row-acts">
              {!noRetry && att && (
                <button type="button" className="btn solid sm" onClick={() => setPhase('ready')} autoFocus>
                  Try again
                </button>
              )}
              <button type="button" className="btn sm ghost" onClick={() => onClose(false)} autoFocus={noRetry || !att}>
                Close
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Sheet>
  );
}
