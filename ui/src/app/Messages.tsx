import { useEffect, useState } from 'react';
import { Arrow } from '../components/Brand';
import { useMedia } from '../lib/media';
import { Avatar } from './bits';
import { Conversation, ago } from './Conversation';
import { profileOf } from './profileKit';
import type { ChatSummary, Engine, EngineView } from './engine/types';

// Messages: every match is a conversation. Wide windows show the list and the open thread side by
// side; phones and narrow windows show one, then the other. Before a match there is nothing to say
// to anyone, and the page says so.

export const MESSAGES_SUB = 'Private conversations with your matches. No fee, nothing to sign.';

/** Unread messages across every conversation. */
export const unreadTotal = (view: EngineView): number => (view.chats ?? []).reduce((n, c) => n + c.unread, 0);

function Row({ c, view, on, now, onOpen }: { c: ChatSummary; view: EngineView; on: boolean; now: number; onOpen: () => void }) {
  const row = view.directory.find((d) => d.handle === c.handle);
  const headline = profileOf(row?.profile).headline;
  const last = c.last;
  const preview = !last
    ? 'Say hello'
    : `${last.from === 'me' ? 'You: ' : ''}${last.text.trim() ? last.text.replace(/\s+/g, ' ').trim() : last.hasFile ? 'Sent a file' : ''}`;
  return (
    <li>
      <button
        type="button"
        className={`mrow${on ? ' is-on' : ''}${c.unread ? ' is-unread' : ''}`}
        onClick={onOpen}
        aria-current={on ? 'true' : undefined}
        aria-label={`@${c.handle}${c.unread ? `, ${c.unread} unread` : ''}`}
      >
        {/* Every row here is a match, so the vermilion ring means only one thing: something new from them. */}
        <Avatar handle={c.handle} mutual={c.unread > 0} size={40} />
        <span className="mrow-t">
          <span className="mrow-top">
            <b data-seal className="mrow-who">
              @{c.handle}
            </b>
            {last && <span className="mrow-at mono">{ago(last.at, now)}</span>}
          </span>
          {/* Chain view: who you talk to, and what was said, never reach the ledger. */}
          {headline && (
            <span className="mrow-head" data-seal>
              {headline}
            </span>
          )}
          <span className="mrow-prev">
            {last?.hasFile && (
              <svg className="mrow-clip" viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden>
                <path
                  d="M14.3 7.4 8.2 13.5a4 4 0 0 1-5.7-5.7l6.1-6.1a2.67 2.67 0 0 1 3.8 3.8l-6.1 6.1a1.33 1.33 0 0 1-1.9-1.9l5.7-5.6"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
            <span className={`mrow-prev-t${last ? '' : ' is-hello'}`} data-seal>
              {preview}
            </span>
            {c.unread > 0 && <span className="mrow-n mono">{c.unread}</span>}
          </span>
        </span>
      </button>
    </li>
  );
}

export function MessagesPage({
  view,
  engine,
  pair,
  joined,
  room,
  onOpen,
  onAutoOpen,
  onBack,
  onOpenPair,
  onRoom,
}: {
  view: EngineView;
  engine: Engine | null;
  /** The open conversation, from the URL. */
  pair: string | null;
  joined: boolean;
  room: string;
  onOpen: (handle: string) => void;
  /** Opens a conversation the person didn't pick (the newest, on wide windows): no history step to go back to. */
  onAutoOpen?: (handle: string) => void;
  onBack: () => void;
  onOpenPair: (handle: string) => void;
  onRoom: () => void;
}) {
  const mobile = useMedia('(max-width: 760px)');
  // Below this the list and the thread side by side leave the thread too narrow to read both handles.
  const wide = useMedia('(min-width: 1180px)');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const chats = view.chats;
  const available = joined && !!engine?.chatThread && !!chats;
  const has = (h: string | null) => !!h && !!chats?.some((c) => c.handle === h);
  const two = !mobile && wide;
  const showing = view.ready && available && !!chats.length;
  const unknown = showing && !!pair && !has(pair);

  // Wide windows always show a conversation. With none in the URL, the newest one is opened once and put in the URL,
  // so it stays open when another thread gets a message, and the person never loses their place mid-sentence.
  const first = showing ? chats[0]!.handle : null;
  useEffect(() => {
    if (two && !pair && first) (onAutoOpen ?? onOpen)(first);
    // Only when the URL has no conversation: a reorder of the list must not move the open one.
  }, [two, pair, first]);

  const head = (
    <header className="page-head">
      <h1 className="page-title">Messages</h1>
      <p className="page-sub">{MESSAGES_SUB}</p>
    </header>
  );

  if (!showing) {
    const watching = view.ready && !joined;
    return (
      <>
        {head}
        <section className="card msgs-empty">
          <div className="msgs-empty-art" aria-hidden>
            <span className="mono" data-seal={joined ? '' : undefined}>
              @{joined ? view.me : 'you'}
            </span>
            <span className="msgs-empty-join">
              <i />
              <b />
              <i />
            </span>
            <span className="mono dim">@ · · ·</span>
          </div>
          {!view.ready ? (
            <p className="convo-loading mono">
              <span className="spin" /> Opening the room…
            </p>
          ) : (
            <>
              <h2 className="msgs-empty-t">{watching ? 'Take a seat to write to your matches.' : 'Conversations open after a match.'}</h2>
              <p className="msgs-empty-p">
                {watching
                  ? 'You’re watching the live room. Conversations are only between members who sealed for each other.'
                  : 'When someone you sealed for seals for you too, you can write to each other here.'}
              </p>
              <button className="btn solid sm" onClick={onRoom}>
                Go to the room <Arrow />
              </button>
            </>
          )}
        </section>
      </>
    );
  }

  // The conversation on screen: the one in the URL. Until the effect above puts the newest one there, wide windows show it.
  const active = has(pair) ? pair : two && !pair ? first : null;
  const nope = unknown && (
    <p className="msgs-note mono" role="status">
      No conversation with <span data-seal>@{pair}</span>. Conversations open only between matches.
    </p>
  );

  const list = (
    <aside className="msgs-list" aria-label="Conversations">
      {!mobile && (
        <header className="msgs-list-head">
          <h1 className="msgs-title">Messages</h1>
        </header>
      )}
      <ul className="msgs-rows" data-lenis-prevent>
        {chats.map((c) => (
          <Row key={c.handle} c={c} view={view} on={c.handle === active} now={now} onOpen={() => onOpen(c.handle)} />
        ))}
      </ul>
    </aside>
  );

  const thread = (h: string) => (
    <Conversation key={`${view.me}:${h}`} them={h} view={view} engine={engine} room={room} onBack={two ? undefined : onBack} onOpenPair={() => onOpenPair(h)} />
  );

  if (two)
    return (
      <div className="card msgs">
        {list}
        <div className="msgs-pane">{active ? thread(active) : <div className="msgs-pane-note">{nope}</div>}</div>
      </div>
    );

  if (active) return <div className={`msgs-one${mobile ? ' is-phone' : ' card'}`}>{thread(active)}</div>;

  return (
    <>
      {mobile && head}
      {nope}
      <div className={`msgs-solo card${mobile ? ' is-phone' : ''}`}>{list}</div>
    </>
  );
}
