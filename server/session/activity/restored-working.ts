// The sessions that are "working" only because a file kept from before this server started says so, with the time it gave.
// The first word of the session itself ends that: from then on its flag is this server's own, and nothing old may clear it.
const restored = new Map<string, number>();

/** Restored as working and found to have ended, with nothing heard from the session itself yet. */
const corrected = new Set<string>();

/** Heard from before the file was read; null once it was. */
let heardFirst: Set<string> | null = new Set();

export function noteRestoredWorking(sessions: readonly { id: string; working: boolean; at?: number | undefined }[]): void {
  sessions.filter(({ id, working }) => working && !heardFirst?.has(id)).forEach(({ id, at }) => restored.set(id, at ?? 0));
  heardFirst = null;
}

/** The session said something, or its flag moved. */
export function noteTurnHeard(sessionId: string): void {
  heardFirst?.add(sessionId);
  restored.delete(sessionId);
  corrected.delete(sessionId);
}

/** The turn it was restored in is over, by the agent's own record. */
export function noteCorrected(sessionId: string): void {
  restored.delete(sessionId);
  corrected.add(sessionId);
}

/** Only that record says that it is idle. */
export const isOnlyCorrected = (sessionId: string): boolean => corrected.has(sessionId);

/** When the flag was last known to be set, or null when it is not a restored one any more. */
export const restoredWorkingAt = (sessionId: string): number | null => restored.get(sessionId) ?? null;
