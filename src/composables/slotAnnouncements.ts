// What the server says of a terminal slot that its cell has to know (#4216). Apart from the terminal's view, because the
// slot of a cell on another page has none, and it reconnects all the same.
function announcer<T extends unknown[]>() {
  const listeners = new Set<(...news: T) => void>();
  return {
    on(listener: (...news: T) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    announce: (...news: T): void => listeners.forEach((listener) => listener(...news)),
  };
}

/** The server says it has closed the slot's session. */
export const { on: onSlotClosed, announce: announceClosedSlot } = announcer<[slotKey: string]>();

/** The server named the slot's session while no view was there to hear it. */
export const { on: onSlotSession, announce: announceSlotSession } = announcer<[slotKey: string, sessionId: string, cwd: string | null]>();
