// Records a server keeps on its own disk, by key, and the one way to change them: one change at a time, on disk before
// it counts.
import path from "node:path";
import { rename } from "node:fs/promises";
import { hasErrnoCode, messageOf } from "../../errors.js";
import { writeFileAtomic } from "../../files/atomic-write.js";
import { readTextFile } from "./read-text-file.js";

export interface SavedFile<T> {
  /** What was saved, or null when there is nothing. Rejects when that cannot be told now. */
  read: () => Promise<unknown>;
  write: (records: readonly T[]) => Promise<void>;
}

export interface SavedMap<T> {
  /** Once every change asked for before is made. */
  current: () => Promise<ReadonlyMap<string, T>>;
  /** As it is this moment, whatever is still to be changed; empty until it was read. */
  now: () => ReadonlyMap<string, T>;
  /** Resolves with what `apply` returns. Rejects, with nothing changed, when the change cannot be saved. */
  change: <R>(apply: (records: Map<string, T>) => R) => Promise<R>;
  /** For what has happened whether or not it can be saved. */
  record: (apply: (records: Map<string, T>) => void) => Promise<void>;
  /** Once everything asked for so far is on disk, or has failed to be. */
  idle: () => Promise<void>;
}

export interface SavedMapOptions<T> {
  file: SavedFile<T>;
  /** The saved records as a new process finds them. */
  restore: (saved: unknown) => Map<string, T>;
  /** Logged with the reason when a `record` could not be saved. */
  unsaved: string;
}

const isSame = <T>(before: ReadonlyMap<string, T>, after: ReadonlyMap<string, T>): boolean =>
  before.size === after.size && [...after].every(([key, record]) => before.get(key) === record);

export function createSavedMap<T>({ file, restore, unsaved }: SavedMapOptions<T>): SavedMap<T> {
  let records: Map<string, T> | null = null;
  /** What happened is not on disk yet: the next `record` writes it, though it changes nothing itself. */
  let isBehind = false;
  let last: Promise<unknown> = Promise.resolve();
  const inOrder = <R>(step: () => Promise<R>): Promise<R> => {
    const done = last.then(step);
    last = done.catch(() => undefined);
    return done;
  };
  // Read again after a failure, and nothing is written until it was read: what is on the disk would be lost.
  const loaded = async (): Promise<Map<string, T>> => {
    const known = records ?? restore(await file.read());
    records = known;
    return known;
  };
  const write = async (next: ReadonlyMap<string, T>): Promise<void> => {
    await file.write([...next.values()]);
    isBehind = false;
  };
  const writeIfPossible = async (next: ReadonlyMap<string, T>): Promise<void> => {
    isBehind = true;
    await write(next).catch((err: unknown) => console.warn(`${unsaved}: ${messageOf(err)}`));
  };
  return {
    current: () => inOrder(loaded),
    now: () => records ?? new Map(),
    idle: () => last.then(() => undefined),
    change: (apply) =>
      inOrder(async () => {
        const before = await loaded();
        const next = new Map(before);
        const result = apply(next);
        if (!isSame(before, next)) await write(next);
        records = next;
        return result;
      }),
    record: (apply) =>
      inOrder(async () => {
        const before = await loaded();
        const next = new Map(before);
        apply(next);
        records = next;
        if (isBehind || !isSame(before, next)) await writeIfPossible(next);
      }),
  };
}

function textOf(file: string): string | null {
  try {
    return readTextFile(file);
  } catch (err) {
    if (hasErrnoCode(err) && err.code === "ENOENT") return null;
    throw err;
  }
}

function parsedOrNothing(text: string | null): { value: unknown } | null {
  if (text === null) return null;
  try {
    return { value: JSON.parse(text) };
  } catch {
    return { value: undefined };
  }
}

/** What `file` holds now, or null when there is none. Throws when that cannot be told, or is not `isWhole`. */
export function readWhole(file: string, isWhole: (saved: unknown) => boolean): unknown {
  const saved = parsedOrNothing(textOf(file));
  if (saved === null || isWhole(saved.value)) return saved?.value ?? null;
  throw new Error(`${file} is not as MulmoTerminal writes it. Repair it, or move it away to start with none.`);
}

/** The records in `file`. One that is no JSON is set aside rather than written over; `what` names it in the log. */
export const savedJsonFile = <T>(file: string, what: string): SavedFile<T> => ({
  async read() {
    const text = textOf(file);
    if (text === null) return null;
    try {
      const saved: unknown = JSON.parse(text);
      return saved;
    } catch (err) {
      const aside = `${file}.unreadable-${Date.now()}`;
      await rename(file, aside);
      console.error(`${what} are no JSON and were moved to ${aside}: ${messageOf(err)}`);
      return null;
    }
  },
  write: (records) => writeFileAtomic(file, JSON.stringify(records, null, 2)),
});

/** The same for records that must not be taken for none: what `isWhole` does not know is left where it is, and every read
 *  refused until somebody has looked at it. */
export const strictJsonFile = <T>(file: string, isWhole: (saved: unknown) => boolean): SavedFile<T> => ({
  ...savedJsonFile<T>(file, file),
  read: async () => readWhole(file, isWhole),
});

const DEFAULT_BIND_HOST = "127.0.0.1";

// By address: servers can share a home, and each rewrites the whole of its file. Two cannot listen on one address.
export function perServerFile(home: string, base: string, host: string, port: string | number): string {
  const suffix = host === DEFAULT_BIND_HOST ? "" : `-${host.replace(/[^\w.-]/g, "_")}`;
  return path.join(home, `${base}-${port}${suffix}.json`);
}
