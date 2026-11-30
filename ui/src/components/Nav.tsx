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
  let el: Element | null = null;
  try {
    el = document.querySelector(hash);
  } catch {
    return; // not a valid selector, so not one of our anchors
  }
  if (!el) return;
  // The target says how much room it needs above it (its scroll-margin-top: the docs' headings clear the sticky bar
  // on phones); anything without one clears the nav pill.
  const offset = parseFloat(getComputedStyle(el).scrollMarginTop) || 88;
  const lenis = (window as unknown as { __lenis?: { scrollTo: (t: Element, o?: object) => void; resize: () => void } }).__lenis;
  // Lenis caps a scroll at the page height it last measured; on a fresh load the page is still growing, so measure now.
  lenis?.resize();
  if (lenis) lenis.scrollTo(el, { offset: -offset, duration: 1.3 });
  else glide(el, offset);
}

/**
 * Native smooth scroll to `el`, re-aimed if it stops short. Motion restores the scroll position after it measures an
 * element that comes into view mid-glide (window.scrollTo(0, y)), which cancels a native smooth scroll part way; and a
 * section above can still grow on a fresh load. So when the page comes to rest away from the target, glide again,
 * a few times at most, and never after the reader scrolls themselves.
 */
function glide(el: Element, offset: number) {
  const target = () => Math.min(el.getBoundingClientRect().top + window.scrollY - offset, document.documentElement.scrollHeight - window.innerHeight);
  let user = false;
  const mark = () => (user = true);
  const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
  events.forEach((e) => window.addEventListener(e, mark, { passive: true, once: true }));
  const done = () => events.forEach((e) => window.removeEventListener(e, mark));
  let tries = 3;
  let last = -1;
  let still = 0;
  const started = performance.now();
  window.scrollTo({ top: target(), behavior: 'smooth' });
  const watch = () => {
    if (user || performance.now() - started > 4000) return done();
    const y = window.scrollY;
    still = Math.abs(y - last) < 0.5 ? still + 1 : 0;
    last = y;
    if (still >= 8) {
      if (Math.abs(target() - y) <= 4 || tries-- <= 0) return done();
      still = 0;
      window.scrollTo({ top: target(), behavior: 'smooth' });
    }
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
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
  // The app itself, not /apple or a 404 under /app/: those still offer Launch app.
  const onApp = path === '/app' || path === '/app/';
  const { scrollY } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [tucked, setTucked] = useState(false);

  useMotionValueEvent(scrollY, 'change', (y) => {
    setScrolled(y > 24);
    // In the docs on a phone, the pill and the docs bar would take a fifth of the screen. Reading down, the pill
    // slides away and the bar moves up (docs.css); any scroll back up brings it back.
    if (!path.startsWith('/docs') || window.innerWidth > 900 || y < 120) return setTucked(false);
    const prev = scrollY.getPrevious() ?? y;
    if (y > prev + 4) setTucked(true);
    else if (y < prev - 4) setTucked(false);
  });
  useEffect(() => setTucked(false), [path]);
  useEffect(() => {
    document.documentElement.classList.toggle('nav-tucked', tucked && !open);
    return () => document.documentElement.classList.remove('nav-tucked');
  }, [tucked, open]);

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
    <header className={`site-nav${scrolled || open ? ' is-scrolled' : ''}${open ? ' is-open' : ''}${tucked && !open ? ' is-tucked' : ''}`}>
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
