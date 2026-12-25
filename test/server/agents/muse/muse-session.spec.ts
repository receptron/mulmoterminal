// @vitest-environment node
// The spawn watcher that maps a MulmoTerminal session key to the id muse minted for it. It used
// to take the FIRST new row in the workspace — with two spawns in one directory, or a `before`
// snapshot a busy sqlite answered empty, that guess mapped a cell to somebody else's conversation
// and PERSISTED it, so every cold reconnect after resumed the wrong one (#1533). Now it attributes
// only an unambiguous sole row, and claims it synchronously with the selection — the same rules
// codex and agy already had.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { snapshotMuseSessions, watchForMuseSession, type MuseWatch } from "../../../../server/agents/muse/muse-session.js";
import type { MuseStart } from "../../../../server/agents/muse/muse-start.js";

const WS = "/work/project";
const OTHER_WS = "/work/other";

let home: string;
let priorMuseHome: string | undefined;

const withDb = (fn: (db: DatabaseSync) => void): void => {
  const db = new DatabaseSync(path.join(home, "session-index.db"));
  try {
    fn(db);
  } finally {
    db.close();
  }
};

/** A session in the index, with a log that names the process that began it when `pid` is given. */
const addSession = (id: string, workspace: string, pid?: number, recordedAtMs = 1000): void => {
  const log = path.join(home, `${id}.jsonl`);
  const facts = { payload: { kind: "route_facts", record: { pid } }, recorded_at: recordedAtMs * 1000 };
  if (pid !== undefined) writeFileSync(log, `{}\n${JSON.stringify(facts)}\n`);
  withDb((db) => db.prepare("INSERT INTO sessions (session_id, workspace_root, session_log_path) VALUES (?, ?, ?)").run(id, workspace, log));
};

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), "mt-muse-"));
  priorMuseHome = process.env.MUSE_HOME;
  process.env.MUSE_HOME = home;
  withDb((db) => db.exec("CREATE TABLE sessions (session_id TEXT, workspace_root TEXT, session_log_path TEXT)"));
});

afterEach(() => {
  if (priorMuseHome === undefined) delete process.env.MUSE_HOME;
  else process.env.MUSE_HOME = priorMuseHome;
  rmSync(home, { recursive: true, force: true });
});

const OWN = 42;
const ANOTHERS = 77;
const startedByOwn = async () => (start: MuseStart) => start.pid === OWN;

/** Cancelled by itself after a while, as a look has no end of its own. */
const opts = (claimed: Set<string>, over: Partial<MuseWatch> = {}): MuseWatch => {
  const end = Date.now() + 200;
  return { claimed, isCancelled: () => Date.now() > end, startedByOwn, canTellStarter: true, mayGuess: () => true, ...over };
};
const QUICK = { guessForMs: 60, intervalMs: 10, laterIntervalMs: 10 };
const later = (ms: number, act: () => void) => setTimeout(act, ms);

describe("watchForMuseSession", () => {
  it("attributes the sole fresh row, and claims it synchronously with the selection", async () => {
    addSession("old-1", WS);
    const before = await snapshotMuseSessions(WS);
    addSession("new-1", WS);
    const claimed = new Set<string>();
    expect(await watchForMuseSession(WS, before, opts(claimed), QUICK)).toBe("new-1");
    expect(claimed.has("new-1")).toBe(true);
  });

  // The failure #1533 was filed over: taking the FIRST of several new rows is a guess, and the
  // wrong guess is persisted. Codex and agy refuse the same way.
  it("refuses to guess between two fresh rows", async () => {
    const before = await snapshotMuseSessions(WS);
    addSession("new-1", WS);
    addSession("new-2", WS);
    expect(await watchForMuseSession(WS, before, opts(new Set()), QUICK)).toBeNull();
  });

  // Ambiguity is a state, not a verdict: the other spawn's claim shrinks the set to one, which is
  // why the watcher keeps polling instead of returning null on the first ambiguous read.
  it("resolves once another spawn's claim leaves exactly one row", async () => {
    const before = await snapshotMuseSessions(WS);
    addSession("new-1", WS);
    addSession("new-2", WS);
    expect(await watchForMuseSession(WS, before, opts(new Set(["new-1"])), QUICK)).toBe("new-2");
  });

  // The empty-snapshot hole: a busy sqlite answers `before = ∅`, and every EXISTING row then reads
  // as new. Rows already claimed — the registry seeds the set from the persisted conversation log —
  // must not be re-attributed to a fresh spawn.
  it("never attributes a row another session already claims, even from an empty snapshot", async () => {
    addSession("someone-elses", WS);
    expect(await watchForMuseSession(WS, new Set(), opts(new Set(["someone-elses"])), QUICK)).toBeNull();
  });

  it("ignores another workspace's rows", async () => {
    const before = await snapshotMuseSessions(WS);
    addSession("new-1", OTHER_WS);
    expect(await watchForMuseSession(WS, before, opts(new Set()), QUICK)).toBeNull();
  });
});

describe("watchForMuseSession, by the process that a log names", () => {
  it("takes its own among several, and leaves the others alone", async () => {
    addSession("theirs", WS, ANOTHERS);
    addSession("mine", WS, OWN);
    const claimed = new Set<string>();
    expect(await watchForMuseSession(WS, new Set(), opts(claimed), QUICK)).toBe("mine");
    expect([...claimed]).toEqual(["mine"]);
  });

  it("does not take another's for being the only new one", async () => {
    addSession("theirs", WS, ANOTHERS);
    expect(await watchForMuseSession(WS, new Set(), opts(new Set()), QUICK)).toBeNull();
  });

  it("goes on for a first prompt that comes after the first seconds", async () => {
    later(100, () => addSession("mine", WS, OWN));
    expect(await watchForMuseSession(WS, new Set(), opts(new Set()), QUICK)).toBe("mine");
  });

  it("takes its own even when it was there before the look: the server started again", async () => {
    addSession("mine", WS, OWN);
    expect(await watchForMuseSession(WS, await snapshotMuseSessions(WS), opts(new Set()), QUICK)).toBe("mine");
  });

  it("takes the first that its muse began, not one that came of it", async () => {
    addSession("second", WS, OWN, 2000);
    addSession("first", WS, OWN, 1000);
    expect(await watchForMuseSession(WS, new Set(), opts(new Set()), QUICK)).toBe("first");
  });

  it("waits while the processes cannot be told, rather than guessing", async () => {
    addSession("theirs", WS, ANOTHERS);
    expect(await watchForMuseSession(WS, new Set(), opts(new Set(), { startedByOwn: async () => null }), QUICK)).toBeNull();
  });

  it("asks about another's only once, and about nothing while nothing is new", async () => {
    const asked = vi.fn(startedByOwn);
    await watchForMuseSession(WS, new Set(), opts(new Set(), { startedByOwn: asked }), QUICK);
    expect(asked).not.toHaveBeenCalled();
    addSession("theirs", WS, ANOTHERS);
    await watchForMuseSession(WS, new Set(), opts(new Set(), { startedByOwn: asked }), QUICK);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("claims nothing when it is cancelled, or another took it, while it asks", async () => {
    addSession("mine", WS, OWN);
    const claimed = new Set<string>();
    let isOver = false;
    const cancelledMeanwhile = async () => {
      isOver = true;
      return () => true;
    };
    expect(await watchForMuseSession(WS, new Set(), opts(claimed, { isCancelled: () => isOver, startedByOwn: cancelledMeanwhile }), QUICK)).toBeNull();
    expect(claimed.size).toBe(0);
    const takenMeanwhile = async () => {
      claimed.add("mine");
      return () => true;
    };
    expect(await watchForMuseSession(WS, new Set(), opts(claimed, { startedByOwn: takenMeanwhile }), QUICK)).toBeNull();
  });
});

describe("watchForMuseSession, where a log names no process", () => {
  it("does not guess after the first seconds", async () => {
    later(100, () => addSession("new-1", WS));
    expect(await watchForMuseSession(WS, new Set(), opts(new Set()), QUICK)).toBeNull();
  });

  it("does not guess one that was there before", async () => {
    addSession("old-1", WS);
    expect(await watchForMuseSession(WS, new Set(["old-1"]), opts(new Set()), QUICK)).toBeNull();
  });

  it("does not guess for a session without a terminal", async () => {
    addSession("new-1", WS);
    expect(await watchForMuseSession(WS, new Set(), opts(new Set(), { mayGuess: () => false }), QUICK)).toBeNull();
  });

  it("guesses, and ends with the first seconds, on a machine that cannot list processes", async () => {
    const asked = vi.fn(startedByOwn);
    const blind = { canTellStarter: false, startedByOwn: asked, isCancelled: () => false };
    expect(await watchForMuseSession(WS, new Set(), opts(new Set(), blind), QUICK)).toBeNull();
    addSession("new-1", WS, ANOTHERS);
    expect(await watchForMuseSession(WS, new Set(), opts(new Set(), blind), QUICK)).toBe("new-1");
    expect(asked).not.toHaveBeenCalled();
  });
});
