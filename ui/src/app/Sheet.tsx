import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, type PanInfo } from 'motion/react';
import { EASE_OUT } from '../lib/motion';

// The one sheet every dialog in the app uses. On a phone it is a bottom sheet you can drag
// down to dismiss. On a wider screen it is either a centred card (decisions: sealing) or a
// drawer from the right (reading: a member's profile).

const NARROW = '(max-width: 720px)';

export function useNarrow() {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia(NARROW).matches);
  useEffect(() => {
    const m = window.matchMedia(NARROW);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}

const OUT = [0.65, 0, 0.35, 1] as const;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Sheets can stack ("What is a room?" opened from a profile). Only the top one answers Escape and keeps Tab inside it.
const stack: number[] = [];
let nextId = 1;

export function Sheet({
  open,
  onClose,
  label,
  locked = false,
  variant = 'center',
  className = '',
  children,
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  /** While true (a proof is running), the sheet can't be dismissed. */
  locked?: boolean;
  variant?: 'center' | 'drawer';
  className?: string;
  children: React.ReactNode;
}) {
  const narrow = useNarrow();
  const drawer = variant === 'drawer' && !narrow;
  const box = useRef<HTMLDivElement>(null);
  // The latest values, so the key handler below is installed once per opening.
  const latest = useRef({ locked, onClose });
  latest.current = { locked, onClose };

  // A modal dialog: focus moves in when it opens, Tab and Shift+Tab stay inside, Escape closes it (unless a proof
  // is running), and focus goes back to what opened it.
  useEffect(() => {
    if (!open) return;
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const id = nextId++;
    stack.push(id);
    const raf = requestAnimationFrame(() => {
      const el = box.current;
      if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    });
    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id) return;
      if (e.key === 'Escape') {
        if (!latest.current.locked) latest.current.onClose();
        return;
      }
      const el = box.current;
      if (e.key !== 'Tab' || !el) return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.getClientRects().length > 0);
      if (!items.length) {
        e.preventDefault();
        el.focus({ preventScroll: true });
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const at = document.activeElement;
      if (!el.contains(at)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && (at === first || at === el)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      const at = stack.indexOf(id);
      if (at >= 0) stack.splice(at, 1);
      if (back?.isConnected && (!document.activeElement || document.activeElement === document.body || box.current?.contains(document.activeElement)))
        back.focus({ preventScroll: true });
    };
  }, [open]);

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (!locked && (info.offset.y > 110 || info.velocity.y > 600)) onClose();
  };

  const motionProps = narrow
    ? {
        initial: { y: '100%' },
        animate: { y: '0%' },
        exit: { y: '100%', transition: { duration: 0.35, ease: OUT } },
        transition: { duration: 0.55, ease: EASE_OUT },
      }
    : drawer
      ? {
          initial: { x: '104%' },
          animate: { x: '0%' },
          exit: { x: '104%', transition: { duration: 0.32, ease: OUT } },
          transition: { type: 'spring' as const, stiffness: 340, damping: 36 },
        }
      : {
          initial: { opacity: 0, y: 28, scale: 0.97 },
          animate: { opacity: 1, y: 0, scale: 1 },
          exit: { opacity: 0, y: 16, scale: 0.98, transition: { duration: 0.22 } },
          transition: { type: 'spring' as const, stiffness: 380, damping: 32 },
        };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className={`sheet-backdrop${drawer ? ' is-drawer' : ''}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          // A closing backdrop must not swallow the next tap while it fades.
          exit={{ opacity: 0, pointerEvents: 'none' }}
          transition={{ duration: 0.3 }}
          onClick={() => !locked && onClose()}
        >
          <motion.div
            ref={box}
            tabIndex={-1}
            className={`sheet${drawer ? ' is-drawer' : ''} ${className}`}
            role="dialog"
            aria-modal="true"
            aria-label={label}
            data-lenis-prevent
            {...motionProps}
            drag={narrow && !locked ? 'y' : false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={onDragEnd}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-grab" aria-hidden />
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** The sheet's top line: a small label, any small actions, and the close button. */
export function SheetHead({ label, onClose, locked = false, actions }: { label: React.ReactNode; onClose: () => void; locked?: boolean; actions?: React.ReactNode }) {
  return (
    <div className="sheet-head">
      <span className="label">{label}</span>
      {actions && <span className="sheet-head-acts">{actions}</span>}
      <button className="sheet-x" onClick={onClose} disabled={locked} aria-label="Close">
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
          <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  );
}
