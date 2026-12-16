// The last answer the page got for a key, so a view coming back to that key can show it at once
// while it asks again. In memory only: a reload starts empty, so nothing stale outlives the page.

export const LAST_KNOWN_MAX_ENTRIES = 200;

export interface LastKnown<T> {
  /** Undefined when the key was never answered; a stored null means "answered: there is none". */
  get: (key: string) => T | undefined;
  set: (key: string, value: T) => void;
}

const clearers: (() => void)[] = [];

export function createLastKnown<T>(maxEntries = LAST_KNOWN_MAX_ENTRIES): LastKnown<T> {
  const entries = new Map<string, T>();
  clearers.push(() => entries.clear());
  return {
    get: (key) => entries.get(key),
    set(key, value) {
      // Re-inserting moves the key to the newest end, so the first key is the least recently set.
      entries.delete(key);
      entries.set(key, value);
      const oldest = entries.keys().next();
      if (entries.size > maxEntries && !oldest.done) entries.delete(oldest.value);
    },
  };
}

/** Empty every store — for specs, which share this module state. */
export function forgetLastKnown(): void {
  clearers.forEach((clear) => clear());
}
