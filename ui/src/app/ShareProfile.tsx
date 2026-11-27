import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import qrcode from 'qrcode-generator';
import { Sheet, SheetHead, useNarrow } from './Sheet';
import { profilePath, profileUrl, profileUrlText, shareText } from './profileKit';

// Sharing your profile: the link, a copy button, the phone's own share sheet, and a QR code to show
// at an event. Everything here is made on this device: the QR code is drawn from the link with a local
// encoder, and nothing is sent anywhere until you choose to share it.

/** Copies `text`. Resolves false when the browser refuses. */
async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** True for a moment after `flash()`: long enough to read "Copied". */
function useFlash(): [boolean, () => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!on) return;
    const t = window.setTimeout(() => setOn(false), 1600);
    return () => window.clearTimeout(t);
  }, [on]);
  return [on, () => setOn(true)];
}

const canShare = () => typeof navigator !== 'undefined' && typeof navigator.share === 'function';

/** A QR code as crisp SVG: dark modules on a light plate in both themes (scanners expect that), four-module quiet zone. */
export function QrCode({ text, label, px = 200 }: { text: string; label: string; px?: number }) {
  const { size, d } = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text, 'Byte');
    q.make();
    const n = q.getModuleCount();
    const Q = 4;
    // One path, one rectangle per horizontal run of dark modules.
    let path = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!q.isDark(r, c)) continue;
        let e = c;
        while (e + 1 < n && q.isDark(r, e + 1)) e++;
        path += `M${c + Q} ${r + Q}h${e - c + 1}v1h${-(e - c + 1)}z`;
        c = e;
      }
    }
    return { size: n + Q * 2, d: path };
  }, [text]);
  // Whole pixels per module, so every module draws the same width.
  const scale = Math.max(3, Math.floor(px / size));
  return (
    <svg
      className="qr"
      viewBox={`0 0 ${size} ${size}`}
      width={size * scale}
      height={size * scale}
      role="img"
      aria-label={label}
      data-qr={text}
      shapeRendering="crispEdges"
    >
      <rect className="qr-plate" width={size} height={size} rx={1.5} />
      <path className="qr-ink" d={d} />
    </svg>
  );
}

/** "Copy link" for any member's profile: a small action for the profile sheet's top line. */
export function CopyProfileLink({ handle }: { handle: string }) {
  const [done, flash] = useFlash();
  return (
    <button
      type="button"
      className={`link-copy${done ? ' is-done' : ''}`}
      onClick={async () => (await copy(profileUrl(handle))) && flash()}
      aria-label={`Copy a link to @${handle}’s profile`}
    >
      <svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden>
        {done ? (
          <path d="m3.5 8.5 3 3 6-7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <path
            d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.2-2.2a2.6 2.6 0 0 0-3.7-3.7l-.9.9M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.3 9a2.6 2.6 0 0 0 3.7 3.7l.9-.9"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        )}
      </svg>
      <span aria-live="polite">{done ? 'Copied' : 'Copy link'}</span>
    </button>
  );
}

/**
 * A phone can't take a Live seat (Lace is a desktop extension), so it sends a link to the computer that can:
 * the phone's own share sheet, or the clipboard. `handle` is the profile to come back to; without one, the live room.
 */
export function SendToComputer({ handle, className = 'btn solid', children }: { handle?: string | null; className?: string; children: React.ReactNode }) {
  const [done, flash] = useFlash();
  const link = window.location.origin + (handle ? profilePath(handle) : '/app?mode=live');
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        if (canShare()) {
          try {
            await navigator.share({ title: handle ? `@${handle} on Cleave` : 'Cleave · live room', url: link });
          } catch {
            /* dismissed */
          }
        } else if (await copy(link)) flash();
      }}
    >
      <span aria-live="polite">{done ? 'Copied' : children}</span>
    </button>
  );
}

/** The QR code as big as the screen allows, on a light plate, to hold up to a camera across a table. */
function ShowQr({ open, onClose, handle, room }: { open: boolean; onClose: () => void; handle: string; room: string }) {
  const [px, setPx] = useState(320);
  useEffect(() => {
    if (!open) return;
    setPx(Math.min(window.innerWidth * 0.82, window.innerHeight * 0.55, 420));
    // Keep the screen awake while it is shown. A local API: it asks the device, and sends nothing.
    let lock: { release: () => Promise<void> } | undefined;
    let gone = false;
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    try {
      wl?.request('screen')
        .then((l) => {
          if (gone) l.release().catch(() => {});
          else lock = l;
        })
        .catch(() => {});
    } catch {
      /* not allowed here: the code still shows */
    }
    return () => {
      gone = true;
      lock?.release().catch(() => {});
    };
  }, [open]);
  const url = profileUrl(handle);
  return createPortal(
    <Sheet open={open} onClose={onClose} label={`QR code for @${handle}`} className="share-show">
      <SheetHead label="Scan to open" onClose={onClose} />
      <div className="share-show-body">
        <b className="share-show-h" data-seal>
          @{handle}
        </b>
        <QrCode text={url} label={`QR code for ${profileUrlText(handle)}`} px={px} />
        <span className="label share-show-room">{room}</span>
      </div>
    </Sheet>,
    document.body,
  );
}

/** The link, its actions, the honest line about timing, and the QR code. Used on Your seat and in the share sheet. */
export function ShareBody({ handle, room, isLive }: { handle: string; room: string; isLive: boolean }) {
  const url = profileUrl(handle);
  const narrow = useNarrow();
  const [copied, flashCopied] = useFlash();
  const [sent, flashSent] = useFlash();
  const [show, setShow] = useState(false);
  const native = canShare();
  const msg = shareText(handle, room);

  const share = async () => {
    if (native) {
      try {
        await navigator.share({ title: `@${handle} on Cleave`, text: msg, url });
      } catch {
        /* dismissed */
      }
    } else if (await copy(`${msg} ${url}`)) flashSent();
  };

  const text = profileUrlText(handle);
  const host = text.slice(0, text.length - handle.length);

  return (
    <div className={`share${isLive ? '' : ' is-preview'}`}>
      <div className="share-main">
        <p className="share-lead">
          {isLive
            ? 'Anyone who opens your link lands on your profile, one step from sealing for you.'
            : 'On Live, anyone who opens your link lands on your profile, one step from sealing for you.'}
        </p>
        <div className="share-link">
          <span className="share-url mono" title={url}>
            <span className="share-url-host">{host}</span>
            <span data-seal>{handle}</span>
          </span>
          {/* A Sandbox seat has no live profile yet, so there is nothing to send: the link is only a sample. */}
          {isLive && (
            <>
              <button type="button" className={`share-copy${copied ? ' is-done' : ''}`} onClick={async () => (await copy(url)) && flashCopied()}>
                <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button type="button" className="btn sm ghost share-msg" onClick={share}>
                <span aria-live="polite">{native ? 'Share' : sent ? 'Copied' : 'Copy with a message'}</span>
              </button>
            </>
          )}
        </div>
      </div>
      <figure className="share-qr">
        <div className="share-qr-code">
          <QrCode text={url} label={isLive ? `QR code for ${text}` : 'A preview of your QR code'} px={narrow ? 264 : 200} />
          {!isLive && (
            <span className="share-qr-veil mono" aria-hidden>
              Preview
            </span>
          )}
        </div>
        <figcaption>
          <b className="share-qr-h" data-seal>
            @{handle}
          </b>
          {isLive ? 'Show this at an event: they scan, find you, and seal if they want to.' : 'Preview. On Live, this code opens your profile.'}
        </figcaption>
        {isLive && (
          <button type="button" className="btn sm ghost" onClick={() => setShow(true)} aria-haspopup="dialog">
            Show full screen
          </button>
        )}
      </figure>
      <div className="share-notes">
        <ul className="share-fine">
          <li>
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden>
              <rect x="3" y="7" width="10" height="7" rx="2" stroke="currentColor" strokeWidth="1.4" />
              <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" stroke="currentColor" strokeWidth="1.4" />
            </svg>
            The link holds your public handle and nothing else. Opening it seals nothing.
          </li>
          <li className="share-timing">
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden>
              <circle cx="8" cy="8.5" r="5.5" stroke="currentColor" strokeWidth="1.4" />
              <path d="M8 5.6v3l1.9 1.2M6.5 1.8h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
            Share it widely. If only one person has your link, the next seal you get is easy to trace to them.
          </li>
        </ul>
        {!isLive && <p className="share-sandbox">This is a Sandbox seat, so the link doesn’t find you yet. Take a seat on Live to share a link that works.</p>}
      </div>
      {isLive && <ShowQr open={show} onClose={() => setShow(false)} handle={handle} room={room} />}
    </div>
  );
}

/** "Share my profile" on Your seat. */
export function ShareCard({ handle, room, isLive }: { handle: string; room: string; isLive: boolean }) {
  return (
    <section className="card share-card seat-span" aria-label="Share my profile">
      <div className="card-head">
        <span className="label">Share my profile</span>
        <span className="label dim">{isLive ? 'public' : 'preview'}</span>
      </div>
      <ShareBody handle={handle} room={room} isLive={isLive} />
    </section>
  );
}

/** The same, as a sheet: opened from the first-match guide. */
export function ShareSheet({ open, handle, room, isLive, onClose }: { open: boolean; handle: string; room: string; isLive: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} label="Share my profile" className="share-sheet">
      <SheetHead label="Share my profile" onClose={onClose} />
      <ShareBody handle={handle} room={room} isLive={isLive} />
    </Sheet>
  );
}
