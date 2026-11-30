import { useEffect } from 'react';

// The launch splash is inline in index.html (it has to show before any of this loads). It waits for the app to
// say it has something real on screen, then dissolves; it also leaves on its own after 4 s, so it can never trap
// anyone. See the controller script next to #splash in index.html.

let sent = false;

/** Tell the launch splash the app is ready, once `ready` turns true, after the frame that shows it. */
export function useLaunchReady(ready: boolean) {
  useEffect(() => {
    if (!ready || sent) return;
    let t = 0;
    const raf = requestAnimationFrame(() => {
      t = window.setTimeout(() => {
        sent = true;
        window.dispatchEvent(new Event('cleave:ready'));
      });
    });
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [ready]);
}
