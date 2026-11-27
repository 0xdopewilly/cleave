import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useMotionValueEvent, useScroll } from 'motion/react';
import { useChainView } from '../lib/chain';
import { navigate, usePath } from '../lib/router';
import { EASE_OUT } from '../lib/motion';
import { Arrow, GitHubIcon, Mark, REPO, ThemeToggle } from './Brand';
import './nav.css';

type Link = { href: string; label: string };
const LINKS: Link[] = [
  { href: '/#how', label: 'How it works' },
  { href: '/#seats', label: 'Privacy' },
  { href: '/#midnight', label: 'Midnight' },
  { href: '/docs', label: 'Docs' },
  { href: '/deck', label: 'Deck' },
];

export function scrollToHash(hash: string) {
  const el = document.querySelector(hash);
  if (!el) return;
  const lenis = (window as unknown as { __lenis?: { scrollTo: (t: Element, o?: object) => void } }).__lenis;
  if (lenis) lenis.scrollTo(el, { offset: -88, duration: 1.3 });
  else window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 88, behavior: 'smooth' });
}

/** Follow a site link: hashes scroll on the landing page, routes go through the router. */
export function follow(href: string) {
  const [path, hash] = href.split('#');
  const here = window.location.pathname;
  if (hash && (path === '' || path === '/') && here === '/') {
    history.replaceState(null, '', '#' + hash);
    scrollToHash('#' + hash);
    return;
  }
  navigate(href);
  if (hash) window.setTimeout(() => scrollToHash('#' + hash), 420);
}

export function ChainSwitch({ compact = false }: { compact?: boolean }) {
  const { on, toggle } = useChainView();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={`chain-switch${on ? ' is-on' : ''}`}
      onClick={toggle}
      title="See this screen the way Midnight’s public ledger sees it"
      aria-label={compact ? 'Show chain: see this screen the way the public ledger sees it' : undefined}
    >
      {!compact && <span>Show chain</span>}
      <span className="chain-switch-track" aria-hidden>
        <motion.span className="chain-switch-knob" layout transition={{ type: 'spring', stiffness: 700, damping: 38 }} />
      </span>
    </button>
  );
}

function isActive(href: string, path: string) {
  if (href.includes('#')) return false;
  return path === href || path.startsWith(href + '/');
}

export function Nav() {
  const path = usePath();
  const onApp = path.startsWith('/app');
  const { scrollY } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState<string | null>(null);

  useMotionValueEvent(scrollY, 'change', (y) => setScrolled(y > 24));

  // Lock the page behind the open menu, and close it on Escape or a route change.
  useEffect(() => {
    const lenis = (window as unknown as { __lenis?: { stop: () => void; start: () => void } }).__lenis;
    document.documentElement.classList.toggle('menu-open', open);
    if (open) lenis?.stop();
    else lenis?.start();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  useEffect(() => setOpen(false), [path]);

  const go = (href: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    if (open) {
      setOpen(false);
      window.setTimeout(() => follow(href), 360);
    } else follow(href);
  };

  return (
    <header className={`site-nav${scrolled || open ? ' is-scrolled' : ''}${open ? ' is-open' : ''}`}>
      <nav className="nav-pill" aria-label="Main">
        <a href="/" className="nav-brand" onClick={go('/')} aria-label="Cleave, home">
          <Mark />
          <span>Cleave</span>
        </a>

        <ul className="nav-links" onMouseLeave={() => setHover(null)}>
          {LINKS.map((l) => {
            const active = isActive(l.href, path);
            return (
              <li key={l.href}>
                <a
                  href={l.href}
                  className={`nav-link${active ? ' is-active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  onMouseEnter={() => setHover(l.href)}
                  onFocus={() => setHover(l.href)}
                  onClick={go(l.href)}
                >
                  {hover === l.href && (
                    <motion.span layoutId="nav-hover" className="nav-hover" transition={{ type: 'spring', stiffness: 520, damping: 40, mass: 0.6 }} />
                  )}
                  <span className="nav-link-text">{l.label}</span>
                </a>
              </li>
            );
          })}
        </ul>

        <div className="nav-actions">
          <a className="icon-btn nav-gh" href={REPO} target="_blank" rel="noreferrer" aria-label="Source on GitHub">
            <GitHubIcon />
          </a>
          <ThemeToggle />
          {!onApp && (
            <a href="/app" className="btn solid sm nav-cta" onClick={go('/app')}>
              Launch app <Arrow />
            </a>
          )}
          <button type="button" className={`menu-btn${open ? ' is-open' : ''}`} aria-expanded={open} aria-controls="nav-sheet" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen((v) => !v)}>
            <span />
            <span />
          </button>
        </div>
      </nav>

      <AnimatePresence>
        {open && (
          <>
            <motion.div className="nav-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }} onClick={() => setOpen(false)} />
            <motion.div
              id="nav-sheet"
              className="nav-sheet"
              initial={{ clipPath: 'inset(0 0 100% 0 round 22px)' }}
              animate={{ clipPath: 'inset(0 0 0% 0 round 22px)' }}
              exit={{ clipPath: 'inset(0 0 100% 0 round 22px)', transition: { duration: 0.4, ease: [0.65, 0, 0.35, 1] } }}
              transition={{ duration: 0.62, ease: EASE_OUT }}
            >
              <ul>
                {[{ href: '/', label: 'Home' }, ...LINKS, { href: '/app', label: 'Launch app' }].map((l, i) => (
                  <li key={l.href}>
                    <motion.a
                      href={l.href}
                      onClick={go(l.href)}
                      className={isActive(l.href, path) || (l.href === '/' && path === '/') ? 'is-active' : ''}
                      initial={{ y: '110%' }}
                      animate={{ y: '0%' }}
                      exit={{ y: '-60%', opacity: 0, transition: { duration: 0.2 } }}
                      transition={{ duration: 0.7, ease: EASE_OUT, delay: 0.06 + i * 0.035 }}
                    >
                      <span className="i mono">{String(i).padStart(2, '0')}</span>
                      {l.label}
                    </motion.a>
                  </li>
                ))}
              </ul>
              <motion.div className="nav-sheet-foot" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3, duration: 0.5 }}>
                <ThemeToggle withLabel />
                <a href={REPO} target="_blank" rel="noreferrer" className="nav-sheet-gh">
                  <GitHubIcon /> GitHub
                </a>
              </motion.div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </header>
  );
}
