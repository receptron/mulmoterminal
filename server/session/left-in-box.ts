// Text the host typed into a session's input box and did not see submitted (#4264). The next send goes out together
// with it. Whoever sent it was told, and has this long to see to it; what the host sends by itself waits meanwhile.
//
// Ended only by what is certain to be about this box. A key of the user's may have gone to a pane beside it, and a prompt
// the agent reports may be the message before: taken for the end, they would send the text along with the next line.

// Then it is a forgotten draft like any other, which merging loses nothing of.
export const LEFT_TEXT_HOLD_MS = 5 * 60_000;

const leftAt = new Map<string, number>();

// One whose session ended by itself is noted by nobody again.
function dropExpired(): void {
  [...leftAt.keys()].filter((id) => !textLeftInBox(id)).forEach((id) => leftAt.delete(id));
}

/** From a paste until its Enter is confirmed, the box holds what the host typed. */
export function noteBox(sessionId: string, holdsText: boolean): void {
  dropExpired();
  if (holdsText) leftAt.set(sessionId, Date.now());
  else leftAt.delete(sessionId);
}

/** Whether text the host typed may still be in the box. */
export function textLeftInBox(sessionId: string, now = Date.now()): boolean {
  const atMs = leftAt.get(sessionId);
  return atMs !== undefined && now - atMs < LEFT_TEXT_HOLD_MS;
}
