// @vitest-environment node
// The look that maps a MulmoTerminal session to the id muse minted for it. What it takes is PERSISTED, and is what every cold
// reconnect then resumes: it goes by the process a log names, and only where none is named by being the only new session (#1533).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import * as museStart from "../../../../server/agents/muse/muse-start.js";
import { snapshotMuseSessions } from "../../../../server/agents/muse/muse-session.js";
import { watchForMuseSession, type MuseWatch, type StarterAnswer } from "../../../../server/agents/muse/muse-watch.js";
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
  writeFileSync(log, pid === undefined ? "{}\n" : `{}\n${JSON.stringify(facts)}\n`);
  withDb((db) => db.prepare("INSERT INTO sessions (session_id, workspace_root, session_log_path) VALUES (?, ?, ?)").run(id, workspace, log));
};

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), "mt-muse-"));
  priorMuseHome = process.env.MUSE_HOME;
  process.env.MUSE_HOME = home;
  withDb((db) => db.exec("CREATE TABLE sessions (session_id TEXT, workspace_root TEXT, session_log_path TEXT)"));
});

afterEach(() => {
  vi.restoreAllMocks();
  if (priorMuseHome === undefined) delete process.env.MUSE_HOME;
  else process.env.MUSE_HOME = priorMuseHome;
  rmSync(home, { recursive: true, force: true });
});

const OWN = 42;
const ANOTHERS = 77;
const startedByOwn = async () => (start: MuseStart) => start.pid === OWN;

/** Cancelled by itself after a while, as a look has no end of its own. */
const opts = (claimed: Set<string>, over: Partial<MuseWatch> = {}): MuseWatch => {
  const end = Date.now() + 400;
  return { claimed, isCancelled: () => Date.now() > end, startedByOwn, canTellStarter: true, hasTerminal: () => true, ...over };
};
const QUICK = { guessForMs: 200, intervalMs: 5, laterIntervalMs: 10, lostIntervalMs: 10 };
/** For what is found in the end, however slow the machine is. */
const PATIENT = { ...QUICK, guessForMs: 60_000 };
const unending = (over: Partial<MuseWatch> = {}) => opts(new Set(), { ...over, isCancelled: () => false });
const later = (ms: number, act: () => void) => setTimeout(act, ms);

describe("watchForMuseSession", () => {
  it("attributes the sole fresh row, and claims it synchronously with the selection", async () => {
    addSession("old-1", WS);
    const before = await snapshotMuseSessions(WS);
    addSession("new-1", WS);
    const claimed = new Set<string>();
    expect(await watchForMuseSession(WS, before, opts(claimed, { isCancelled: () => false }), PATIENT)).toBe("new-1");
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
    expect(await watchForMuseSession(WS, before, opts(new Set(["new-1"]), { isCancelled: () => false }), PATIENT)).toBe("new-2");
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
    expect(await watchForMuseSession(WS, new Set(), opts(claimed, { isCancelled: () => false }), PATIENT)).toBe("mine");
    expect([...claimed]).toEqual(["mine"]);
  });

  it("does not take another's for being the only new one", async () => {
    addSession("theirs", WS, ANOTHERS);
    expect(await watchForMuseSession(WS, new Set(), opts(new Set()), QUICK)).toBeNull();
  });

  it("goes on for a first prompt that comes after the first seconds", async () => {
    later(250, () => addSession("mine", WS, OWN));
    expect(await watchForMuseSession(WS, new Set(), unending(), QUICK)).toBe("mine");
  });

  it("takes its own even when it was there before the look: the server started again", async () => {
    addSession("mine", WS, OWN);
    expect(await watchForMuseSession(WS, await snapshotMuseSessions(WS), unending(), PATIENT)).toBe("mine");
  });

  it("takes the first that its muse began, not one that came of it", async () => {
    addSession("second", WS, OWN, 2000);
    addSession("first", WS, OWN, 1000);
    expect(await watchForMuseSession(WS, new Set(), unending(), PATIENT)).toBe("first");
  });

  it("waits while the processes cannot be told, rather than guessing", async () => {
    addSession("theirs", WS, ANOTHERS);
    expect(await watchForMuseSession(WS, new Set(), opts(new Set(), { startedByOwn: async () => null }), QUICK)).toBeNull();
  });

  it("asks about another's only once", async () => {
    let questions = 0;
    const claimed = new Set<string>();
    addSession("theirs", WS, ANOTHERS);
    // Its own comes after a few looks, before the check that is made now and then.
    const asked = vi.fn(startedByOwn);
    const isCancelled = () => {
      if (++questions === 10) addSession("mine", WS, OWN);
      return false;
    };
    expect(await watchForMuseSession(WS, new Set(), opts(claimed, { startedByOwn: asked, isCancelled }), PATIENT)).toBe("mine");
    expect(asked).toHaveBeenCalledTimes(2);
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
    later(250, () => addSession("new-1", WS));
    expect(await watchForMuseSession(WS, new Set(), opts(new Set()), QUICK)).toBeNull();
  });

  it("does not guess one that was there before", async () => {
    addSession("old-1", WS);
    expect(await watchForMuseSession(WS, new Set(["old-1"]), opts(new Set()), QUICK)).toBeNull();
  });

  it("does not guess for a session without a terminal", async () => {
    addSession("new-1", WS);
    expect(await watchForMuseSession(WS, new Set(), opts(new Set(), { hasTerminal: () => false }), QUICK)).toBeNull();
  });

  it("guesses, and ends with the first seconds, on a machine that cannot list processes", async () => {
    const asked = vi.fn(startedByOwn);
    const blind = { canTellStarter: false, startedByOwn: asked, isCancelled: () => false };
    expect(await watchForMuseSession(WS, new Set(), opts(new Set(), blind), QUICK)).toBeNull();
    addSession("new-1", WS, ANOTHERS);
    expect(await watchForMuseSession(WS, new Set(), opts(new Set(), blind), PATIENT)).toBe("new-1");
    expect(asked).not.toHaveBeenCalled();
  });
});

describe("watchForMuseSession, in doubt", () => {
  const twoNew = () => {
    addSession("mine", WS, OWN);
    addSession("nameless", WS);
  };
  /** An answer that comes with the third question. */
  const lateAnswer = (first: StarterAnswer) => {
    let asked = 0;
    return async () => (++asked < 3 ? first : await startedByOwn());
  };

  it("does not take the one without a name while whose the other is cannot be told", async () => {
    twoNew();
    expect(await watchForMuseSession(WS, new Set(), opts(new Set(), { startedByOwn: async () => null }), QUICK)).toBeNull();
    expect(await watchForMuseSession(WS, new Set(), unending({ startedByOwn: lateAnswer(null) }), PATIENT)).toBe("mine");
  });

  it("does not take the one without a name beside another's: two were new", async () => {
    addSession("theirs", WS, ANOTHERS);
    addSession("nameless", WS);
    expect(await watchForMuseSession(WS, new Set(), opts(new Set()), QUICK)).toBeNull();
  });

  /** The first log answers this until it was asked for so many times, and what is there from then on. */
  const firstLogAnswers = (early: null | undefined, times: number) => {
    const real = museStart.readMuseStart;
    let asked = 0;
    const isFirst = (log: string) => path.basename(log) === "first.jsonl";
    return vi.spyOn(museStart, "readMuseStart").mockImplementation(async (log) => (isFirst(log) && ++asked <= times ? early : await real(log)));
  };
  const readsOf = (spy: ReturnType<typeof firstLogAnswers>, id: string) => spy.mock.calls.filter(([log]) => path.basename(log) === `${id}.jsonl`).length;

  it.each([
    ["does not name its process yet", null, 4],
    ["cannot be read, however long", undefined, 20],
  ])("waits for a log that %s, rather than taking a muse that ours runs", async (_name, early, times) => {
    addSession("first", WS, OWN, 1000);
    addSession("child", WS, OWN, 2000);
    const spy = firstLogAnswers(early, times);
    expect(await watchForMuseSession(WS, new Set(), unending(), PATIENT)).toBe("first");
    expect([readsOf(spy, "first"), readsOf(spy, "child")]).toEqual([times + 1, 1]);
  });

  it.each([
    ["an old log that is gone", undefined],
    ["an old log that names none", null],
  ])("waits for %s only a few times", async (_name, early) => {
    addSession("first", WS);
    addSession("mine", WS, OWN);
    const spy = firstLogAnswers(early, 1000);
    expect(await watchForMuseSession(WS, new Set(["first"]), unending(), PATIENT)).toBe("mine");
    expect(readsOf(spy, "first")).toBe(5);
  });

  it("drops a guess when the terminal was lost while it was made", async () => {
    addSession("new-1", WS);
    const claimed = new Set<string>();
    // Here the terminal is asked about right before the claim alone.
    expect(await watchForMuseSession(WS, new Set(), opts(claimed, { canTellStarter: false, hasTerminal: () => false }), QUICK)).toBeNull();
    expect(claimed.size).toBe(0);
  });

  it("gives one session to one of two looks that find it together", async () => {
    addSession("mine", WS, OWN);
    const claimed = new Set<string>();
    let waiting = 0;
    let release: () => void = () => {};
    const both = new Promise<void>((resolve) => (release = resolve));
    const together = async () => {
      if (++waiting === 2) release();
      await both;
      return () => true;
    };
    const look = () => watchForMuseSession(WS, new Set(), opts(claimed, { startedByOwn: together }), QUICK);
    expect((await Promise.all([look(), look()])).sort()).toEqual(["mine", null]);
  });
});

describe("watchForMuseSession, its end", () => {
  it("ends for a session without a terminal once its agent is gone, with nothing new to ask about", async () => {
    expect(await watchForMuseSession(WS, new Set(), unending({ hasTerminal: () => false, startedByOwn: async () => "over" }), QUICK)).toBeNull();
  });

  it("ends once the agent is gone though the terminal is open, asking only now and then", async () => {
    let reads = 0;
    // Asked about once a look.
    const isCancelled = () => ++reads < 0;
    const asked = vi.fn(async (): Promise<StarterAnswer> => "over");
    expect(await watchForMuseSession(WS, new Set(), opts(new Set(), { isCancelled, startedByOwn: asked }), { ...QUICK, guessForMs: 0 })).toBeNull();
    expect([reads, asked.mock.calls.length]).toEqual([20, 1]);
  });

  it("does not take the agent for gone in the first seconds", async () => {
    addSession("mine", WS, OWN);
    let asked = 0;
    const startedByLate = async () => (++asked < 3 ? "over" : await startedByOwn());
    expect(await watchForMuseSession(WS, new Set(), unending({ startedByOwn: startedByLate }), PATIENT)).toBe("mine");
  });

  it("goes on for a session without a terminal while it cannot be told", async () => {
    const asked = vi.fn(async () => null);
    expect(await watchForMuseSession(WS, new Set(), opts(new Set(), { hasTerminal: () => false, startedByOwn: asked }), QUICK)).toBeNull();
    expect(asked.mock.calls.length).toBeGreaterThan(3);
  });
});
