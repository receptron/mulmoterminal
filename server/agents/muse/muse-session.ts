// Where `muse` keeps its sessions, and the questions the list / resume / badge paths ask of them.
//
// muse is codex-shaped: it mints its own session id and tells nobody, so a fresh spawn is watched
// until a new row appears (spawn-muse.ts) and the mapping is logged so a cold reconnect can resume
// it. What it does NOT share with codex is where it writes that down — everything a reader wants
// is a row in ONE sqlite index, `~/.local/share/muse/session-index.db`:
//
//   session_id        muse's own id, the argument to `muse resume <id>`
//   workspace_root    the cwd it was started in — so the launcher's per-directory listing is a
//                     WHERE clause rather than a scan
//   model_id, title, updated_at_us   what a row in that listing shows
//   session_log_path  the session.jsonl the two header badges are folded out of (muse-usage.ts)
//
// Every query below is BY THOSE KEYS rather than `SELECT … FROM sessions` filtered in JS: the log
// this index points at reaches tens of megabytes on a working day, and the index grows with every
// session on the machine, so "read the whole table to answer one id" is paid by a watcher polling
// twice a second and by a badge poll per cell.
import path from "node:path";
import { queryReadOnlySqlite, type SqliteRow as Row } from "../sqlite-read.js";
import { agentHome } from "../agent-homes.js";
import { readMuseStart, type MuseStart } from "./muse-start.js";

/** Where muse keeps everything. `MUSE_HOME` is honoured for the same reason `GROK_HOME` is: a spec
 *  (and a sandboxed run) must be able to point the reads somewhere that is not the developer's own
 *  disk. Read at call time, not captured, so setting it in a test still takes effect. */
const museHome = (): string => agentHome("muse");
const museSessionIndexPath = (): string => path.join(museHome(), "session-index.db");

export interface MuseSessionMeta {
  id: string;
  workspaceRoot: string | null;
  modelId: string | null;
  title: string;
  updatedAtUs: number | null;
}

/** One read-only query against the index, opened and closed around it (sqlite-read.ts). */
// `?? []` keeps every existing caller reading exactly as before; the title reader below asks the
// variant that can still tell an unreadable index from an empty one.
const queryMuseIndex = (sql: string, params: readonly string[] = []): Promise<Row[]> =>
  queryReadOnlySqlite(museSessionIndexPath(), sql, params).then((rows) => rows ?? []);

const queryMuseIndexOrNull = (sql: string, params: readonly string[] = []): Promise<Row[] | null> => queryReadOnlySqlite(museSessionIndexPath(), sql, params);

/** A non-empty string column, or null. Written once: every field below is a column muse may not
 *  have filled in yet, and a blank title or model must read as absent rather than as `""`. */
const text = (row: Row, key: string): string | null => {
  const value = row[key];
  return typeof value === "string" && value.trim() ? value : null;
};

const metaOf = (row: Row): MuseSessionMeta | null => {
  const id = text(row, "session_id");
  if (!id) return null;
  return {
    id,
    workspaceRoot: text(row, "workspace_root"),
    modelId: text(row, "model_id"),
    title: text(row, "title") ?? id,
    updatedAtUs: typeof row.updated_at_us === "number" ? row.updated_at_us : null,
  };
};

/** muse's sessions for one working directory — the launcher's "or resume here" list. */
export async function listMuseSessionsForCwd(cwd: string): Promise<MuseSessionMeta[]> {
  const rows = await queryMuseIndex("SELECT session_id, workspace_root, model_id, title, updated_at_us FROM sessions WHERE workspace_root = ?", [cwd]);
  return rows.map(metaOf).filter((meta): meta is MuseSessionMeta => meta !== null);
}

/** Does muse hold a session by this id in this directory? The cold-resume probe: a row from the
 *  history list IS one of muse's own ids, and this is what separates it from a key that only ever
 *  named a MulmoTerminal session. The cwd is part of the question because `muse resume` is
 *  workspace-scoped, and resuming another directory's session in this one is not what the row on
 *  screen offered. */
export async function museSessionExistsForCwd(id: string, cwd: string): Promise<boolean> {
  const rows = await queryMuseIndex("SELECT 1 FROM sessions WHERE session_id = ? AND workspace_root = ? LIMIT 1", [id, cwd]);
  return rows.length > 0;
}

/** The session.jsonl behind one session, which is where its badges are folded from. */
export async function museSessionLogPath(id: string): Promise<string | null> {
  const rows = await queryMuseIndex("SELECT session_log_path FROM sessions WHERE session_id = ? LIMIT 1", [id]);
  return rows[0] ? text(rows[0], "session_log_path") : null;
}

/** The same log, only when the session belongs to this directory — for a read whose id comes off a
 *  request, scoped by cwd for `museSessionTitle`'s reason below. */
export async function museSessionLogPathInCwd(id: string, cwd: string): Promise<string | null> {
  const rows = await queryMuseIndex("SELECT session_log_path FROM sessions WHERE session_id = ? AND workspace_root = ? LIMIT 1", [id, cwd]);
  return rows[0] ? text(rows[0], "session_log_path") : null;
}

/** What muse's own index calls a session — the same `title` column its history list shows, or null
 *  before muse has written one (#2123). Not `first_user_prompt`, which sits beside it: the rule for
 *  this row is "what the agent's own store calls the session", and for muse that is the title it
 *  keeps rather than the prompt it was opened with. Not the session id either, which the listing
 *  falls back to — an id says less than the blank line it would fill.
 *
 *  SCOPED BY CWD, like `museSessionExistsForCwd` above. muse keeps ONE index for the whole machine,
 *  so `WHERE session_id = ?` alone answers with another project's title for an id that is not this
 *  cell's. copilot's store has the same shape and the same scoping; the two are the only readers
 *  here that have to say so in SQL, because the other four are bound to a directory by where their
 *  file lives. */
export async function museSessionTitle(id: string, cwd: string): Promise<string | null | undefined> {
  const rows = await queryMuseIndexOrNull("SELECT title FROM sessions WHERE session_id = ? AND workspace_root = ? LIMIT 1", [id, cwd]);
  if (rows === null) return undefined; // the index could not be read — say so rather than "none"
  return rows[0] ? (text(rows[0], "title") ?? null) : null;
}

/** The model the index records for a session — the badge's fallback for a session whose log has
 *  not carried a completed turn yet, where there is nothing to fold a model out of. */
export async function museSessionModel(id: string): Promise<string | null> {
  const rows = await queryMuseIndex("SELECT model_id FROM sessions WHERE session_id = ? LIMIT 1", [id]);
  return rows[0] ? text(rows[0], "model_id") : null;
}

/** The ids a workspace holds right now — the "before" of the spawn watcher. */
export async function snapshotMuseSessions(cwd: string): Promise<Set<string>> {
  const rows = await queryMuseIndex("SELECT session_id FROM sessions WHERE workspace_root = ?", [cwd]);
  return new Set(rows.map((row) => text(row, "session_id")).filter((id): id is string => id !== null));
}

interface MuseRow {
  id: string;
  log: string | null;
}

async function museRowsIn(cwd: string): Promise<MuseRow[]> {
  const rows = await queryMuseIndex("SELECT session_id, session_log_path FROM sessions WHERE workspace_root = ?", [cwd]);
  return rows.flatMap((row) => {
    const id = text(row, "session_id");
    return id === null ? [] : [{ id, log: text(row, "session_log_path") }];
  });
}

export interface MuseWatch {
  /** The ids that already belong to a session. */
  claimed: Set<string>;
  isCancelled: () => boolean;
  /** Whether a session was begun by the muse this look is for, or null when that cannot be told now. */
  startedByOwn: () => Promise<((start: MuseStart) => boolean) | null>;
  /** Whether this machine can answer that at all. */
  canTellStarter: boolean;
  /** Whether a session that names no process may be taken for being the only new one. */
  mayGuess: () => boolean;
}

export interface MuseWatchTiming {
  guessForMs: number;
  intervalMs: number;
  laterIntervalMs: number;
}

const TIMING: MuseWatchTiming = { guessForMs: 15_000, intervalMs: 500, laterIntervalMs: 3000 };

const sole = <T>(items: readonly T[]): T | undefined => (items.length === 1 ? items[0] : undefined);

/** One look after another at the sessions of a directory, for the one that belongs to the muse we started. */
class MuseLook {
  // Who began a session does not change, so another's is asked about once.
  private readonly anothers = new Set<string>();

  constructor(
    private readonly cwd: string,
    private readonly before: ReadonlySet<string>,
    private readonly watch: MuseWatch,
  ) {}

  async find(mayGuess: boolean): Promise<string | undefined> {
    const rows = (await museRowsIn(this.cwd)).filter(({ id }) => !this.watch.claimed.has(id) && !this.anothers.has(id));
    const begun = await Promise.all(rows.map(async ({ id, log }) => ({ id, start: log === null ? null : await readMuseStart(log) })));
    const named = this.watch.canTellStarter ? begun.flatMap(({ id, start }) => (start ? [{ id, start }] : [])) : [];
    const own = await this.ownOf(named);
    if (own !== undefined) return own;
    const unnamed = begun.filter(({ id }) => !named.some((row) => row.id === id));
    // One that was there before and names no process never will.
    unnamed.filter(({ id }) => this.before.has(id)).forEach(({ id }) => this.anothers.add(id));
    return mayGuess ? sole(unnamed.filter(({ id }) => !this.before.has(id)))?.id : undefined;
  }

  // The first one: a muse that this one runs as a command, and a second session it begins itself, come later.
  private async ownOf(named: readonly { id: string; start: MuseStart }[]): Promise<string | undefined> {
    if (named.length === 0) return undefined;
    const isOwn = await this.watch.startedByOwn();
    if (isOwn === null) return undefined;
    named.filter(({ start }) => !isOwn(start)).forEach(({ id }) => this.anothers.add(id));
    return named.filter(({ start }) => isOwn(start)).sort((a, b) => a.start.recordedAtMs - b.start.recordedAtMs)[0]?.id;
  }
}

/**
 * The id muse minted for a session we started. muse writes it down with the first prompt, which can be hours away, so the
 * look goes on until it is cancelled: whose a session is comes from the process its log names, not from when it appeared.
 *
 * Where that cannot be told (a log that names no process, a machine that cannot list them), only the sole new row of the
 * first seconds is taken (#1533): what is taken is PERSISTED, and a wrong one is what every cold reconnect then resumes.
 *
 * It is claimed HERE, synchronously with the last check, not in the caller's `.then`: two watchers awaiting the same tick
 * would otherwise both take the same row.
 */
export async function watchForMuseSession(
  cwd: string,
  before: ReadonlySet<string>,
  watch: MuseWatch,
  timing: MuseWatchTiming = TIMING,
): Promise<string | null> {
  const guessUntil = Date.now() + timing.guessForMs;
  const look = new MuseLook(cwd, before, watch);
  while (!watch.isCancelled()) {
    const isEarly = Date.now() < guessUntil;
    if (!isEarly && !watch.canTellStarter) return null;
    const found = await look.find(isEarly && watch.mayGuess());
    if (found !== undefined && !watch.isCancelled() && !watch.claimed.has(found)) {
      watch.claimed.add(found);
      return found;
    }
    await new Promise((resolve) => setTimeout(resolve, isEarly ? timing.intervalMs : timing.laterIntervalMs).unref());
  }
  return null;
}
