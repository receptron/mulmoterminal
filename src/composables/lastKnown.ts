// The last answer the page got for a key, so a view coming back to that key can show it at once
// while it asks again. In memory only: a reload starts empty, so nothing stale outlives the page.

export const LAST_KNOWN_MAX_ENTRIES = 200;

export interface LastKnown<T> {
  /** Undefined when the key was never answered; a stored null means "answered: there is none". */
  get: (key: string) => T | undefined;
  set: (key: string, value: T) => void;
  /** A setter for one request, taken when it starts: it writes nothing once the stores were forgotten since. */
  setterFor: (key: string) => (value: T) => void;
}

const clearers: (() => void)[] = [];
let generation = 0;

function boundedSet<T>(entries: Map<string, T>, maxEntries: number, key: string, value: T): void {
  // Re-inserting moves the key to the newest end, so the first key is the least recently set.
  entries.delete(key);
  entries.set(key, value);
  const oldest = entries.keys().next();
  if (entries.size > maxEntries && !oldest.done) entries.delete(oldest.value);
}

export function createLastKnown<T>(maxEntries = LAST_KNOWN_MAX_ENTRIES): LastKnown<T> {
  const entries = new Map<string, T>();
  clearers.push(() => entries.clear());
  const set = (key: string, value: T) => boundedSet(entries, maxEntries, key, value);
  return {
    get: (key) => entries.get(key),
    set,
    setterFor(key) {
      const startedIn = generation;
      return (value) => {
        if (startedIn === generation) set(key, value);
      };
    },
  };
}

/** Empty every store, and drop what any request already under way would write — for specs. */
export function forgetLastKnown(): void {
  generation += 1;
  clearers.forEach((clear) => clear());
}
