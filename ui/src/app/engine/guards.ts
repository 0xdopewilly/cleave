// Small concurrency guards the Live engine uses. No DOM, so the root tests run them in Node.
// SPDX-License-Identifier: Apache-2.0

/**
 * Wraps an async job so only one run is in flight: a call while it runs gets the same promise (two clicks on
 * "Check new seals", or a seal's follow-up while a check runs, never send the same transactions twice).
 * `onBusy` hears true when a run starts and false when it settles, either way.
 */
export function oneAtATime<T>(job: () => Promise<T>, onBusy?: (busy: boolean) => void): () => Promise<T> {
  let running: Promise<T> | null = null;
  return () => {
    if (running) return running;
    onBusy?.(true);
    const run = (async () => job())().finally(() => {
      running = null;
      onBusy?.(false);
    });
    running = run;
    return run;
  };
}

/**
 * Orders overlapping reads: each read takes a ticket when it starts, and its answer is applied only if no read that
 * started later has been applied already, and the state it carries (`height`, the block it is as of) isn't older
 * than the one on screen (load-balanced indexer nodes can lag each other). An out-of-order reply is dropped, so it
 * can't roll the view back or add feed rows twice.
 */
export class ReadOrder {
  private started = 0;
  private applied = 0;
  private height = 0;

  start(): number {
    return ++this.started;
  }

  /** Whether the read with `ticket`, as of block `height`, should be applied. When it says yes, it records it. */
  accept(ticket: number, height?: number): boolean {
    if (ticket < this.applied) return false;
    if (height !== undefined && height < this.height) return false;
    this.applied = ticket;
    if (height !== undefined) this.height = height;
    return true;
  }
}
