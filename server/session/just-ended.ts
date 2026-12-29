// The sessions whose agent ended a moment ago (#4396). An agent's hook is posted by a process of its own, so one sent before the
// end can arrive after it. For a while only: the same id may go on outside this server, in the user's own terminal.

/** Longer than an agent that was told to end may take, and than its hook posters wait. */
export const LATE_HOOK_WINDOW_MS = 60_000;

const endedAt = new Map<string, number>();

const isRecent = (at: number, now: number): boolean => now - at < LATE_HOOK_WINDOW_MS;

export function noteJustEnded(id: string, now: number = Date.now()): void {
  [...endedAt].filter(([, at]) => !isRecent(at, now)).forEach(([old]) => endedAt.delete(old));
  endedAt.set(id, now);
}

/** It runs again. */
export function forgetJustEnded(id: string): void {
  endedAt.delete(id);
}

export function hasJustEnded(id: string, now: number = Date.now()): boolean {
  const at = endedAt.get(id);
  return at !== undefined && isRecent(at, now);
}
