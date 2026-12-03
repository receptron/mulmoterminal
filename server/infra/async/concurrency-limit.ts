// A ceiling on how many of one kind of work run at once, shared by every caller: `mapConcurrent`
// bounds one batch, this bounds calls that arrive on their own (#3801). The work past the ceiling
// waits its turn, first come first served.

export type Limited = <T>(run: () => Promise<T>) => Promise<T>;

interface LimitState {
  running: number;
  waiting: (() => void)[];
}

export function concurrencyLimit(limit: number): Limited {
  const ceiling = Math.max(1, Math.floor(Number.isFinite(limit) ? limit : 1));
  const state: LimitState = { running: 0, waiting: [] };

  // A finished run hands its slot straight to the next waiter rather than freeing it: freed, a
  // caller arriving in between could take it before the waiter wakes, and both would run.
  const acquire = async (): Promise<void> => {
    if (state.running < ceiling) {
      state.running += 1;
      return;
    }
    await new Promise<void>((resolve) => state.waiting.push(resolve));
  };
  const release = (): void => {
    const next = state.waiting.shift();
    if (next) next();
    else state.running -= 1;
  };

  return async <T>(run: () => Promise<T>): Promise<T> => {
    await acquire();
    try {
      return await run();
    } finally {
      release();
    }
  };
}
