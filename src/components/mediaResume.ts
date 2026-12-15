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

/** The time to seek to in the new version: where it was, or the end when the new one is shorter. */
export function resumeTime_s(state: PlaybackState, duration_s: number): number {
  const at = Number.isFinite(state.time_s) && state.time_s > 0 ? state.time_s : 0;
  return Number.isFinite(duration_s) && duration_s >= 0 ? Math.min(at, duration_s) : at;
}
