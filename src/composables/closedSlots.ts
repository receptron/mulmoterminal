// The terminal slots whose session the server says it has closed (#4216). Apart from the terminal's view, because the
// slot of a cell on another page has none, and it reconnects all the same.
type ClosedSlotListener = (slotKey: string) => void;

const listeners = new Set<ClosedSlotListener>();

export function onSlotClosed(listener: ClosedSlotListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function announceClosedSlot(slotKey: string): void {
  listeners.forEach((listener) => listener(slotKey));
}
