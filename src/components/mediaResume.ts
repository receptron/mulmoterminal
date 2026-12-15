// Where a video or sound picks up after the file under it was rewritten (#4059). The pane swaps the
// element's `src` for the new version, and a browser treats any new `src` as a new medium: back to
// the start, paused. Pure: the two URLs and what the element was doing in, the place to resume out.

export interface PlaybackState {
  time_s: number;
  paused: boolean;
}

const VERSION_PARAM = "v";

const withoutVersion = (src: string): string | null => {
  try {
    const url = new URL(src, "https://origin.invalid");
    url.searchParams.delete(VERSION_PARAM);
    return url.toString();
  } catch {
    return null;
  }
};

/** Whether `next` is the same file as `previous` at another version — the only change that resumes.
 *  Opening a different file starts it from the beginning, as opening a file always has. */
export function isNewVersionOfSameFile(previous: string, next: string): boolean {
  if (previous === "" || next === "" || previous === next) return false;
  const before = withoutVersion(previous);
  return before !== null && before === withoutVersion(next);
}

export interface ResumePlan {
  time_s: number;
  play: boolean;
}

/** Where the new version picks up: where it was, or its end when it is shorter — and it plays on only
 *  if it was playing and there is something left to play. */
export function resumePlan(state: PlaybackState, duration_s: number): ResumePlan {
  const at = Number.isFinite(state.time_s) && state.time_s > 0 ? state.time_s : 0;
  const knownEnd = Number.isFinite(duration_s) && duration_s >= 0;
  const time_s = knownEnd ? Math.min(at, duration_s) : at;
  return { time_s, play: !state.paused && !(knownEnd && time_s >= duration_s) };
}

/** What to remember across a swap of `src`. A new version of the same file keeps what it already
 *  remembers — a second rewrite before the first loaded finds the player reset, not where it was —
 *  or takes the player's state now; anything else forgets. */
export function pendingAcrossSwap(pending: PlaybackState | null, previous: string, next: string, now: () => PlaybackState | null): PlaybackState | null {
  if (!isNewVersionOfSameFile(previous, next)) return null;
  return pending ?? now();
}
