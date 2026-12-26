// The name of a codex session: what the user gave it with `/rename`, or what codex named it itself.
//
// It is not in the rollout. codex appends it to `$CODEX_HOME/session_index.jsonl`, one
// `{id, thread_name, updated_at}` per naming, and resolves a name by taking the LAST non-empty
// entry for an id (`find_thread_names_by_ids` in codex-rs/rollout/src/session_index.rs). Clearing
// a name is not an empty entry — codex rewrites the file without those lines — so this file is
// append-only nearly always and occasionally SHORTER than it was.
//
// Which is why the cache below re-folds the whole file rather than continuing from a byte offset:
// a rewrite makes an offset point into the middle of someone else's line, and the reward for
// getting that right is a file that is a few hundred bytes on every machine measured.
import { stat } from "node:fs/promises";
import path from "node:path";
import { forEachJsonlRecord } from "../../infra/fs/jsonl-file.js";
import { presenceOfStatError } from "../../session/transcript/mark-prune.js";

const SESSION_INDEX_FILE = "session_index.jsonl";

/** One rename, or null for any other line. Empty names are dropped here rather than stored: codex
 *  ignores them when resolving, so an entry carrying one must not shadow the name before it. */
export function parseThreadNameEntry(doc: Record<string, unknown>): { id: string; name: string } | null {
  const { id, thread_name: threadName } = doc;
  if (typeof id !== "string" || !id || typeof threadName !== "string") return null;
  const name = threadName.trim();
  return name ? { id, name } : null;
}

/** Fold one index line into the names so far. Later entries win, which is what makes a second
 *  `/rename` stick. The streamed read below and the array reader go through this one rule, so
 *  what a spec drives is what the server runs. */
export function foldThreadName(names: Map<string, string>, doc: Record<string, unknown>): void {
  const entry = parseThreadNameEntry(doc);
  if (entry) names.set(entry.id, entry.name);
}

/** The current name per thread id. Takes an ARRAY, so it is the shape a spec can drive. */
export function foldThreadNames(docs: readonly Record<string, unknown>[]): Map<string, string> {
  const names = new Map<string, string>();
  docs.forEach((doc) => foldThreadName(names, doc));
  return names;
}

/** codex's home from its sessions root. `codexSessionsRoot()` is the one place that builds the
 *  root, as `join(home, "sessions")`, so the parent IS the home — pinned by a spec next door. */
export const codexHomeOf = (sessionsRoot: string): string => path.dirname(sessionsRoot);

// Re-read only when the file itself changed. The listing and the name watch both poll this, and a
// rename is rare enough that almost every one of those reads can be answered by a single stat.
// One entry per codex home: with a second login configured, sessions of both are read in turn.
interface IndexStamp {
  size: number;
  mtime_ms: number;
}
const cache = new Map<string, IndexStamp & { names: ReadonlyMap<string, string> }>();
// The scan under way per file, shared by everyone who saw the same file: the watch asks for every
// running session at once.
const scans = new Map<string, IndexStamp & { names: Promise<ReadonlyMap<string, string> | undefined> }>();

const EMPTY: ReadonlyMap<string, string> = new Map();

/** The names in one home's index: empty when there is no such file, undefined when it could not be
 *  read and no earlier read of it is left. */
async function readIndex(codexHome: string): Promise<ReadonlyMap<string, string> | undefined> {
  const file = path.join(codexHome, SESSION_INDEX_FILE);
  const stamp = await stampOf(file);
  if (stamp === "absent") {
    cache.delete(file);
    return EMPTY;
  }
  const cached = cache.get(file);
  if (stamp === "unknown") return cached?.names;
  if (cached && cached.size === stamp.size && cached.mtime_ms === stamp.mtime_ms) return cached.names;
  const running = scans.get(file);
  if (running && running.size === stamp.size && running.mtime_ms === stamp.mtime_ms) return running.names;
  const scan = { ...stamp, names: scanIndex(file, stamp, cached?.names) };
  scans.set(file, scan);
  try {
    return await scan.names;
  } finally {
    if (scans.get(file) === scan) scans.delete(file);
  }
}

async function scanIndex(file: string, stamp: IndexStamp, before: ReadonlyMap<string, string> | undefined): Promise<ReadonlyMap<string, string> | undefined> {
  const names = new Map<string, string>();
  try {
    await forEachJsonlRecord(file, (doc) => foldThreadName(names, doc));
  } catch {
    // Unreadable mid-scan: keep whatever the last complete read said rather than blanking every
    // renamed row until the next change to the file.
    return before;
  }
  cache.set(file, { ...stamp, names });
  return names;
}

/** Every name codex has recorded, by thread id. Empty when the file is absent — a codex old
 *  enough not to write one, or a user who has never renamed anything — or cannot be read. */
export const readThreadNames = async (codexHome: string): Promise<ReadonlyMap<string, string>> => (await readIndex(codexHome)) ?? EMPTY;

/** One thread's name: null when it has none, undefined when the index could not be read. */
export async function readThreadName(codexHome: string, threadId: string): Promise<string | null | undefined> {
  const names = await readIndex(codexHome);
  return names && (names.get(threadId) ?? null);
}

/** Forgets the memoised indexes. For specs, which write a new one per temp directory. */
export const resetThreadNameCache = (): void => cache.clear();

async function stampOf(file: string): Promise<IndexStamp | "absent" | "unknown"> {
  try {
    const { size, mtimeMs } = await stat(file);
    return { size, mtime_ms: mtimeMs };
  } catch (err) {
    return presenceOfStatError(err) === "absent" ? "absent" : "unknown";
  }
}
