import { lazy, Suspense, useEffect } from 'react';
import { MotionConfig } from 'motion/react';
import Lenis from 'lenis';
import { Nav } from './components/Nav';
import { ChainViewProvider } from './lib/chain';
import { usePath } from './lib/router';
import { isFinePointer, prefersReducedMotion } from './lib/motion';
import Landing from './landing/Landing';

// The app talks to Midnight (WASM ledger, proof provider, Lace), so it loads only when /app opens.
const AppView = lazy(() => import('./app/AppView'));
const Deck = lazy(() => import('./deck/Deck'));

function useSmoothScroll() {
  useEffect(() => {
    // Smooth wheel scrolling on desktop only. Touch keeps native momentum, which is already ideal.
    if (!isFinePointer() || prefersReducedMotion()) return;
    const lenis = new Lenis({ lerp: 0.105, wheelMultiplier: 0.95, smoothWheel: true });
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

export function App() {
  const path = usePath();
  const onApp = path.startsWith('/app');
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
        <Nav onApp={onApp} />
        {onApp ? (
          <Suspense fallback={<div className="app-loading label">Opening the ledger…</div>}>
            <AppView />
          </Suspense>
        ) : (
          <Landing />
        )}
      </ChainViewProvider>
    </MotionConfig>
  );
}
