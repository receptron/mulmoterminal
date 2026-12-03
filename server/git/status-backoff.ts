// How long a git-status answer may be served again instead of read anew. A read that took long is
// the sign of a machine where starting git is slow (#3801): reading again on every poll only adds
// to the load that made it slow. So a slow read is reused for a while, in proportion to how slow it
// was; a quick one is never reused, so a machine that is fine sees no change. Pure.

/** A read quicker than this is not reused at all. */
export const SLOW_READ_MS = 1000;
/** A slow read is reused for this many times as long as it took… */
export const REUSE_FACTOR = 5;
/** …but never longer than this. */
export const MAX_REUSE_MS = 60_000;

export interface PastRead {
  /** How long the read took. */
  readMs: number;
  /** When it finished, ms since the epoch. */
  endedAt: number;
}

/** How long after it finished `read` may be served again; 0 for a read that was quick. */
export function reuseWindowMs(readMs: number): number {
  if (!Number.isFinite(readMs) || readMs < SLOW_READ_MS) return 0;
  return Math.min(MAX_REUSE_MS, readMs * REUSE_FACTOR);
}

/** Whether `past` may answer a read asked for at `now`. A forced read (`fresh`) never reuses. */
export function mayReuse(past: PastRead | undefined, now: number, fresh: boolean): boolean {
  if (fresh || !past) return false;
  const age = now - past.endedAt;
  return age >= 0 && age < reuseWindowMs(past.readMs);
}
