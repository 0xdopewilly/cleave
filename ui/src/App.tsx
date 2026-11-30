import { lazy, Suspense, useEffect } from 'react';
import { MotionConfig } from 'motion/react';
import Lenis from 'lenis';
import { Nav } from './components/Nav';
import { ChainViewProvider } from './lib/chain';
import { navigate, usePath } from './lib/router';
import { isFinePointer, prefersReducedMotion } from './lib/motion';
import { useLaunchReady } from './lib/splash';
import Landing from './landing/Landing';

// The app talks to Midnight (WASM ledger, proof provider, Lace), so it loads only when /app (or a /u/ profile link) opens.
const AppView = lazy(() => import('./app/AppView'));
const Deck = lazy(() => import('./deck/Deck'));
const Docs = lazy(() => import('./docs/Docs'));

function useSmoothScroll() {
  useEffect(() => {
    // Smooth wheel scrolling on desktop only. Touch keeps native momentum, which is already ideal.
    if (!isFinePointer() || prefersReducedMotion()) return;
    const lenis = new Lenis({ lerp: 0.11, wheelMultiplier: 0.95, smoothWheel: true });
    (window as unknown as { __lenis?: Lenis }).__lenis = lenis;
    let raf = 0;
    const loop = (t: number) => {
      lenis.raf(t);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      lenis.destroy();
      delete (window as unknown as { __lenis?: Lenis }).__lenis;
    };
  }, []);
}

/** A route and the pages under it: /docs and /docs/faq, never /docsx. */
const under = (path: string, root: string) => path === root || path.startsWith(`${root}/`);

/** The app (one address: its pages live in the query), and a member's profile link (/u/<handle>), which opens in it. */
const isApp = (path: string) => path === '/app' || path === '/app/' || path.startsWith('/u/');

/** The website's own pages: the landing page (with its #sections) and the docs. Anything else is a 404. */
const isSite = (path: string) => path === '/' || path === '/index.html' || under(path, '/docs');

/** A path nobody linked to: say so, and offer the two ways in. */
function NotFound({ path }: { path: string }) {
  // An /app… address holds the launch splash (index.html); there is no room to wait for here.
  useLaunchReady(true);
  useEffect(() => {
    const before = document.title;
    document.title = 'Page not found · Cleave';
    return () => {
      document.title = before;
    };
  }, []);
  return (
    <main className="not-found wrap">
      <p className="eyebrow">404</p>
      <h1 className="not-found-t">Nothing at this address.</h1>
      <p className="lead">
        <code className="mono">{path.length > 48 ? `${path.slice(0, 47)}…` : path}</code> isn’t a page on Cleave. The room and the website are one click away.
      </p>
      <div className="not-found-acts">
        <a className="btn solid" href="/app" onClick={(e) => (e.preventDefault(), navigate('/app'))}>
          Open the app
        </a>
        <a className="btn" href="/" onClick={(e) => (e.preventDefault(), navigate('/'))}>
          Go to the website
        </a>
      </div>
    </main>
  );
}

function Page({ path }: { path: string }) {
  if (isApp(path)) return <AppView />;
  if (under(path, '/docs')) return <Docs />;
  if (!isSite(path)) return <NotFound path={path} />;
  return <Landing />;
}

export function App() {
  const path = usePath();
  useSmoothScroll();
  if (under(path, '/deck'))
    return (
      <MotionConfig reducedMotion="user">
        <Suspense fallback={null}>
          <Deck />
        </Suspense>
      </MotionConfig>
    );
  return (
    <MotionConfig reducedMotion="user">
      <ChainViewProvider>
        {/* The app has its own shell; the site's nav belongs to the website and the docs. */}
        {!isApp(path) && <Nav />}
        <Suspense fallback={<div className="route-loading" aria-busy="true" />}>
          <Page path={path} />
        </Suspense>
      </ChainViewProvider>
    </MotionConfig>
  );
}
