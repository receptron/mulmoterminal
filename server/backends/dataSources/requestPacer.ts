// Spaces the requests made to one source a fixed interval apart, however many callers start at
// once: each caller claims the next free slot before waiting, so concurrent ones queue rather than
// all seeing an idle source.
export interface PacerClock {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

export type Pace = () => Promise<void>;

export function createPacer(intervalMs: number, clock: PacerClock): Pace {
  let nextFreeAt = Number.NEGATIVE_INFINITY;
  return async () => {
    const now = clock.now();
    const slot = Math.max(now, nextFreeAt);
    nextFreeAt = slot + intervalMs;
    if (slot > now) await clock.sleep(slot - now);
  };
}
