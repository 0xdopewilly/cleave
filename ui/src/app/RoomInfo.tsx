import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Arrow } from '../components/Brand';
import { Sheet, SheetHead } from './Sheet';
import { follow } from '../components/Nav';
import { short } from './LivePanel';
import { SITE } from './profileKit';

// "What is a room?": the short answer to what a room is, how people get in, how to find someone and how to share
// yourself. It opens from the Room page's header, the front door, and a profile a stranger lands on. The sheet is
// portalled to <body>: the page it sits in animates with a transform, which would trap a fixed overlay inside it.

const THREATS = 'https://github.com/0xdopewilly/cleave/blob/main/THREAT-MODEL.md#l1-a-second-key-or-a-helper-can-test-a-seal';

interface RoomInfoProps {
  room: string;
  isLive: boolean;
  /** The live contract's address, once it is read. */
  address?: string;
  /** A watcher without a seat: the sheet offers one. */
  onJoin?: () => void;
}

export function RoomInfoSheet({ open, onClose, room, isLive, address, onJoin }: RoomInfoProps & { open: boolean; onClose: () => void }) {
  const doc = (to: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    onClose();
    follow(to);
  };

  const site = SITE.replace(/^https:\/\//, '');
  const facts: [string, React.ReactNode][] = [
    ['Members', 'Up to 1,024, each a key, a handle and a public profile. A seal proves it came from a member, never which one.'],
    [
      'Getting in',
      'Choose Live, connect Lace, pick a handle, write a short profile and press Join: one transaction. Anyone can join this demo room. In a closed room the operator admits each key.',
    ],
    [
      'Finding people',
      <>
        Search the Members list by handle, role or what they’re open to, or open someone’s link, <span className="mono">{site}/u/&lt;handle&gt;</span>.
      </>,
    ],
    ['Sharing yourself', 'Your seat › Share my profile has your link and a QR code to show at an event.'],
    ['Never shown', 'Who sealed for whom. Nobody acting alone can see it, the operator included.'],
  ];

  return createPortal(
    <Sheet open={open} onClose={onClose} label="What is a room?" className="room-info">
      <SheetHead label={room} onClose={onClose} />
      <div className="room-info-top">
        <h2 className="sheet-title">What is a room?</h2>
        <p className="sheet-sub">
          {isLive ? (
            <>
              A room is one Cleave contract. This one runs on Midnight Preview
              {address ? (
                <>
                  , at <span className="mono">{short(address)}</span>,
                </>
              ) : null}{' '}
              and holds its member directory and every seal made in it.
            </>
          ) : (
            'A room is one Cleave contract, holding its member directory and every seal made in it. The Sandbox runs the same contract in this tab, with a simulated cast.'
          )}
        </p>
      </div>
      <dl className="room-facts">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt className="label">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="room-info-fine">
        In this open room anyone can mint a second key and use it to test whether a member sealed for them, so treat it as a demo. A closed room keeps
        its operator key private, but its operator can still admit extra keys. See the{' '}
        <a href={THREATS} target="_blank" rel="noreferrer">
          threat model
        </a>
        .
      </p>
      <div className="room-info-acts">
        {onJoin && (
          <button
            type="button"
            className="btn solid sm"
            onClick={() => {
              onClose();
              onJoin();
            }}
          >
            Take a seat <Arrow />
          </button>
        )}
        <a className="btn sm" href="/docs/faq#what-is-a-room" onClick={doc('/docs/faq#what-is-a-room')}>
          Rooms in the docs
        </a>
        <a className="btn sm ghost" href="/docs/live-room" onClick={doc('/docs/live-room')}>
          The open room
        </a>
      </div>
    </Sheet>,
    document.body,
  );
}

/**
 * The question as a button, and the sheet it opens. `link` sits on its own (a page header, the front door);
 * `inline` reads as part of a sentence (a profile's fine print).
 */
export function RoomInfo({ variant = 'link', ...props }: RoomInfoProps & { variant?: 'link' | 'inline' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={variant === 'inline' ? 'room-info-inline' : 'room-info-btn'} onClick={() => setOpen(true)} aria-haspopup="dialog">
        {variant === 'link' && (
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden>
            <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.3" />
            <path d="M8 7.2v3.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            <circle cx="8" cy="5.1" r="0.85" fill="currentColor" />
          </svg>
        )}
        What is a room?
      </button>
      <RoomInfoSheet open={open} onClose={() => setOpen(false)} {...props} />
    </>
  );
}
