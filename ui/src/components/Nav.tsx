import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useMotionValueEvent, useScroll } from 'motion/react';
import { useChainView } from '../lib/chain';
import { navigate } from '../lib/router';
import { EASE_OUT } from '../lib/motion';
import './nav.css';

const LINKS = [
  { href: '#how', label: 'Protocol' },
  { href: '#chain', label: 'What the chain sees' },
  { href: '#index', label: 'Index' },
  { href: '#board', label: 'Board' },
];

export function ChainSwitch({ compact = false }: { compact?: boolean }) {
  const { on, toggle } = useChainView();
  return (
    <button type="button" role="switch" aria-checked={on} className={`chain-switch${on ? ' is-on' : ''}`} onClick={toggle}>
      {!compact && <span className="label">Show chain</span>}
      <span className="chain-switch-track" aria-hidden>
        <motion.span className="chain-switch-knob" layout transition={{ type: 'spring', stiffness: 700, damping: 38 }} />
      </span>
      {compact && <span className="sr-only">Show chain</span>}
    </button>
  );
}

export function scrollToHash(hash: string) {
  const el = document.querySelector(hash);
  if (!el) return;
  const lenis = (window as unknown as { __lenis?: { scrollTo: (t: Element, o?: object) => void } }).__lenis;
  if (lenis) lenis.scrollTo(el, { offset: -72, duration: 1.4 });
  else el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function Nav({ onApp = false }: { onApp?: boolean }) {
  const { scrollY } = useScroll();
  const [hidden, setHidden] = useState(false);
  const [solid, setSolid] = useState(false);
  const [open, setOpen] = useState(false);
  const last = useRef(0);

  useMotionValueEvent(scrollY, 'change', (y) => {
    const dy = y - last.current;
    last.current = y;
    setSolid(y > 8);
    if (open) return;
    if (y < 120) setHidden(false);
    else if (dy > 6) setHidden(true);
    else if (dy < -6) setHidden(false);
  });

  useEffect(() => {
    document.documentElement.style.overflow = open ? 'hidden' : '';
  }, [open]);

  const go = (href: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    setOpen(false);
    if (onApp) navigate('/' + href);
    else window.setTimeout(() => scrollToHash(href), open ? 380 : 0);
  };

  return (
    <>
      <motion.header
        className={`nav${solid ? ' is-solid' : ''}${onApp ? ' night' : ''}`}
        animate={{ y: hidden ? '-100%' : '0%' }}
        transition={{ duration: 0.5, ease: EASE_OUT }}
      >
        <div className="wrap nav-row">
          <a
            href="/"
            className="nav-brand"
            onClick={(e) => {
              e.preventDefault();
              navigate('/');
            }}
          >
            <span className="wordmark">MUTUAL</span>
            <span className="label nav-issue">Nº 001</span>
          </a>
          {!onApp && (
            <nav className="nav-links" aria-label="Sections">
              {LINKS.map((l) => (
                <a key={l.href} href={l.href} onClick={go(l.href)}>
                  <span className="roll">
                    <span>{l.label}</span>
                    <span aria-hidden>{l.label}</span>
                  </span>
                </a>
              ))}
            </nav>
          )}
          <div className="nav-actions">
            <ChainSwitch />
            {!onApp && (
              <a
                className="btn solid nav-cta"
                href="/app"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/app');
                }}
              >
                <span className="roll">
                  <span>Open app</span>
                  <span aria-hidden>Open app</span>
                </span>
                <span className="arrow">→</span>
              </a>
            )}
            <button type="button" className={`nav-burger${open ? ' is-open' : ''}`} aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              <span />
              <span />
            </button>
          </div>
        </div>
      </motion.header>

      <AnimatePresence>
        {open && (
          <motion.div
            className={`nav-sheet${onApp ? ' night' : ''}`}
            initial={{ clipPath: 'inset(0 0 100% 0)' }}
            animate={{ clipPath: 'inset(0 0 0% 0)' }}
            exit={{ clipPath: 'inset(0 0 100% 0)' }}
            transition={{ duration: 0.6, ease: EASE_OUT }}
          >
            <div className="wrap nav-sheet-inner">
              <span className="label">Contents</span>
              {[...LINKS, { href: '/app', label: 'Open the app' }].map((l, i) => (
                <motion.a
                  key={l.href}
                  href={l.href}
                  className="nav-sheet-link"
                  initial={{ y: 40, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: 20, opacity: 0 }}
                  transition={{ delay: 0.12 + i * 0.05, duration: 0.6, ease: EASE_OUT }}
                  onClick={(e) => {
                    if (l.href === '/app') {
                      e.preventDefault();
                      setOpen(false);
                      navigate('/app');
                    } else go(l.href)(e);
                  }}
                >
                  <span className="label">§ 0{i + 1}</span>
                  <span>{l.label}</span>
                </motion.a>
              ))}
              <div className="nav-sheet-foot">
                <ChainSwitch />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
