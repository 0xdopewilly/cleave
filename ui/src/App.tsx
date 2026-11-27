import { lazy, Suspense, useEffect } from 'react';
import { MotionConfig } from 'motion/react';
import Lenis from 'lenis';
import { Nav } from './components/Nav';
import { ChainViewProvider } from './lib/chain';
import { usePath } from './lib/router';
import { isFinePointer, prefersReducedMotion } from './lib/motion';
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

/** The app's own pages, and a member's profile link (/u/<handle>), which opens in the app. */
const isApp = (path: string) => path.startsWith('/app') || path.startsWith('/u/');

function Page({ path }: { path: string }) {
  if (isApp(path)) return <AppView />;
  if (path.startsWith('/docs')) return <Docs />;
  return <Landing />;
}

export function App() {
  const path = usePath();
  useSmoothScroll();
  if (path.startsWith('/deck'))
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
