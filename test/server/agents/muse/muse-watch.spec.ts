// @vitest-environment node
// The look that maps a MulmoTerminal session to the id muse minted for it. What it takes is PERSISTED, and is what every cold
// reconnect then resumes: it goes by the process a log names, and only where none is named by being the only new session (#1533).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import * as museStart from "../../../../server/agents/muse/muse-start.js";
import * as museSession from "../../../../server/agents/muse/muse-session.js";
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
  // As muse writes it: other records come before the one that names the process, and after it.
  const others = [{ payload: { kind: "session_created" } }, { payload: { kind: "workspace_facts", record: {} } }];
  const records = pid === undefined ? others : [...others, facts, { payload: { kind: "turn_started" } }];
  writeFileSync(log, records.map((record) => `${JSON.stringify(record)}\n`).join(""));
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
  const taking = { taken: () => claimed, claim: (id: string) => claimed.add(id) };
  return { ...taking, isCancelled: () => Date.now() > end, startedByOwn, canTellStarter: true, hasTerminal: () => true, ...over };
};
const QUICK = { guessForMs: 200, intervalMs: 5, laterIntervalMs: 10, lostIntervalMs: 10 };
/** For what is found in the end, however slow the machine is. */
const PATIENT = { ...QUICK, guessForMs: 60_000 };
const unending = (over: Partial<MuseWatch> = {}) => opts(new Set(), { ...over, isCancelled: () => false });
const later = (ms: number, act: () => void) => setTimeout(act, ms);

describe("watchForMuseSession", () => {
  it("attributes the sole fresh row, and claims it synchronously with the selection", async () => {
    addSession("old-1", WS);
    const before = await museSession.snapshotMuseSessions(WS);
    addSession("new-1", WS);
    const claimed = new Set<string>();
    expect(await watchForMuseSession(WS, before, opts(claimed, { isCancelled: () => false }), PATIENT)).toBe("new-1");
    expect(claimed.has("new-1")).toBe(true);
  });

  // The failure #1533 was filed over: taking the FIRST of several new rows is a guess, and the
  // wrong guess is persisted. Codex and agy refuse the same way.
  it("refuses to guess between two fresh rows", async () => {
    const before = await museSession.snapshotMuseSessions(WS);
    addSession("new-1", WS);
    addSession("new-2", WS);
    expect(await watchForMuseSession(WS, before, opts(new Set()), QUICK)).toBeNull();
  });

  // Ambiguity is a state, not a verdict: the other spawn's claim shrinks the set to one, which is
  // why the watcher keeps polling instead of returning null on the first ambiguous read.
  it("resolves once another spawn's claim leaves exactly one row", async () => {
    const before = await museSession.snapshotMuseSessions(WS);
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
    const before = await museSession.snapshotMuseSessions(WS);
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
    expect(await watchForMuseSession(WS, await museSession.snapshotMuseSessions(WS), unending(), PATIENT)).toBe("mine");
  });

  it("takes its own without a terminal too, within the first seconds and after", async () => {
    const lost = { hasTerminal: () => false };
    later(60, () => addSession("mine", WS, OWN));
    expect(await watchForMuseSession(WS, new Set(), unending(lost), PATIENT)).toBe("mine");
    expect(await watchForMuseSession(WS, new Set(), unending(lost), { ...QUICK, guessForMs: 0 })).toBe("mine");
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
    addSession("theirs", WS, ANOTHERS);
    const real = museSession.museLogsIn;
    let looks = 0;
    // Its own comes after a few looks, before the check that is made now and then.
    vi.spyOn(museSession, "museLogsIn").mockImplementation(async (cwd) => {
      if (++looks === 10) addSession("mine", WS, OWN);
      return await real(cwd);
    });
    const asked = vi.fn(startedByOwn);
    expect(await watchForMuseSession(WS, new Set(), unending({ startedByOwn: asked }), PATIENT)).toBe("mine");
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

  it("does not go through the candidates once it cannot guess any more", async () => {
    addSession("theirs", WS, ANOTHERS);
    addSession("new-1", WS);
    const taken = vi.fn(() => new Set<string>());
    expect(await watchForMuseSession(WS, new Set(), opts(new Set(), { taken }), { ...QUICK, guessForMs: 0 })).toBeNull();
    expect(taken).not.toHaveBeenCalled();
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

  it("does not guess one that was there before on such a machine", async () => {
    addSession("old-1", WS);
    addSession("new-1", WS);
    expect(await watchForMuseSession(WS, new Set(["old-1"]), unending({ canTellStarter: false }), PATIENT)).toBe("new-1");
  });

  it("reads no log on such a machine, and asks once a look what is taken", async () => {
    Array.from({ length: 30 }, (_, at) => addSession(`new-${at}`, WS));
    const looked = vi.spyOn(museSession, "snapshotMuseSessions");
    const reads = [vi.spyOn(museSession, "museLogsIn"), vi.spyOn(museStart, "readMuseStart")];
    const taken = vi.fn(() => new Set<string>());
    expect(await watchForMuseSession(WS, new Set(), opts(new Set(), { canTellStarter: false, taken, isCancelled: () => false }), QUICK)).toBeNull();
    expect(taken).toHaveBeenCalled();
    expect(taken.mock.calls.length).toBeLessThanOrEqual(looked.mock.calls.length);
    reads.forEach((read) => expect(read).not.toHaveBeenCalled());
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

  /** What the first log answers to one read after the other, and what is there from then on. */
  const firstLogAnswers = (...early: (null | undefined)[]) => {
    const real = museStart.readMuseStart;
    const isFirst = (log: string) => path.basename(log) === "first.jsonl";
    return vi.spyOn(museStart, "readMuseStart").mockImplementation(async (log) => (isFirst(log) && early.length > 0 ? early.shift() : await real(log)));
  };
  const readsOf = (spy: ReturnType<typeof firstLogAnswers>, id: string) => spy.mock.calls.filter(([log]) => path.basename(log) === `${id}.jsonl`).length;
  const times = <T>(count: number, answer: T): T[] => new Array<T>(count).fill(answer);

  it.each([
    ["does not name its process yet", times(4, null)],
    ["cannot be read, however long", times(20, undefined)],
    ["cannot be read at first, and then does not name its process yet", [...times(9, undefined), ...times(4, null)]],
  ])("waits for a log that %s, rather than taking a later one of the same muse", async (_name, early) => {
    addSession("first", WS, OWN, 1000);
    addSession("second", WS, OWN, 2000);
    const reads = early.length + 1;
    const spy = firstLogAnswers(...early);
    // Whether it was there before the look makes no difference: the server may have started again.
    expect(await watchForMuseSession(WS, new Set(["first"]), unending(), PATIENT)).toBe("first");
    expect([readsOf(spy, "first"), readsOf(spy, "second")]).toEqual([reads, 1]);
  });

  it("waits for a log whose path is not there yet", async () => {
    addSession("first", WS, OWN, 1000);
    addSession("second", WS, OWN, 2000);
    const real = museSession.museLogsIn;
    let looks = 0;
    vi.spyOn(museSession, "museLogsIn").mockImplementation(async (cwd) => (++looks <= 8 ? new Map([...(await real(cwd)), ["first", null]]) : await real(cwd)));
    expect(await watchForMuseSession(WS, new Set(), unending(), PATIENT)).toBe("first");
  });

  it("reads a log that never names its process only a few times", async () => {
    addSession("first", WS);
    const real = museSession.museLogsIn;
    let looks = 0;
    // Its own comes well after the last read of the other.
    vi.spyOn(museSession, "museLogsIn").mockImplementation(async (cwd) => {
      if (++looks === 12) addSession("mine", WS, OWN);
      return await real(cwd);
    });
    const spy = firstLogAnswers();
    expect(await watchForMuseSession(WS, new Set(["first"]), unending(), PATIENT)).toBe("mine");
    expect(readsOf(spy, "first")).toBe(5);
  });

  it.each([
    ["the processes cannot be told", null],
    ["its agent's pane is not known yet", "over" as const],
  ])("does not guess the sole new one while %s, though its own was there before", async (_name, early) => {
    addSession("mine", WS, OWN);
    addSession("nameless", WS);
    let asked = 0;
    const startedByLate = async () => (++asked <= 12 ? early : await startedByOwn());
    expect(await watchForMuseSession(WS, new Set(["mine"]), unending({ startedByOwn: startedByLate }), PATIENT)).toBe("mine");
  });

  it("does not guess the sole new one while a log from before cannot be read", async () => {
    addSession("first", WS, OWN);
    addSession("nameless", WS);
    firstLogAnswers(...times(12, undefined));
    expect(await watchForMuseSession(WS, new Set(["first"]), unending(), PATIENT)).toBe("first");
  });

  it("does not take a second one when the first is another's, by then or while it asks", async () => {
    addSession("first", WS, OWN, 1000);
    addSession("second", WS, OWN, 2000);
    expect(await watchForMuseSession(WS, new Set(), opts(new Set(["first"]), { isCancelled: () => false }), PATIENT)).toBeNull();
    const claimed = new Set<string>();
    const takenMeanwhile = async () => {
      claimed.add("first");
      return await startedByOwn();
    };
    expect(await watchForMuseSession(WS, new Set(), opts(claimed, { startedByOwn: takenMeanwhile, isCancelled: () => false }), PATIENT)).toBeNull();
    expect([...claimed]).toEqual(["first"]);
  });

  it("drops a guess when the first seconds ended while it was made", async () => {
    const claimed = new Set<string>();
    const slowly = vi.spyOn(museSession, "snapshotMuseSessions").mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return new Set(["new-1"]);
    });
    const blind = opts(claimed, { canTellStarter: false, isCancelled: () => false });
    expect(await watchForMuseSession(WS, new Set(), blind, { ...QUICK, guessForMs: 40 })).toBeNull();
    expect([claimed.size, slowly.mock.calls.length]).toEqual([0, 1]);
  });

  it("drops a guess when the terminal was lost while it was made", async () => {
    addSession("new-1", WS);
    const claimed = new Set<string>();
    // Asked about as the look begins, and again right before the claim.
    let asked = 0;
    const isLostMeanwhile = () => ++asked === 1;
    expect(await watchForMuseSession(WS, new Set(), opts(claimed, { canTellStarter: false, hasTerminal: isLostMeanwhile }), QUICK)).toBeNull();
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
  it("opens a few logs at once, no more of them, and asks about nothing, once it is cancelled", async () => {
    Array.from({ length: 30 }, (_, at) => addSession(`new-${at}`, WS, OWN));
    let isCancelled = false;
    const opened = vi.spyOn(museStart, "readMuseStart").mockImplementation(async () => {
      await Promise.resolve();
      isCancelled = true;
      return { pid: OWN, recordedAtMs: 1 };
    });
    const asked = vi.fn(startedByOwn);
    expect(await watchForMuseSession(WS, new Set(), opts(new Set(), { isCancelled: () => isCancelled, startedByOwn: asked }), QUICK)).toBeNull();
    expect(opened).toHaveBeenCalledTimes(8);
    expect(asked).not.toHaveBeenCalled();
  });

  it("ends for a session without a terminal once its agent is gone, with nothing new to ask about", async () => {
    expect(await watchForMuseSession(WS, new Set(), unending({ hasTerminal: () => false, startedByOwn: async () => "over" }), QUICK)).toBeNull();
  });

  it("ends once the agent is gone though the terminal is open, asking only now and then", async () => {
    const looked = vi.spyOn(museSession, "museLogsIn");
    const asked = vi.fn(async (): Promise<StarterAnswer> => "over");
    expect(await watchForMuseSession(WS, new Set(), unending({ startedByOwn: asked }), { ...QUICK, guessForMs: 0 })).toBeNull();
    expect([looked.mock.calls.length, asked.mock.calls.length]).toEqual([20, 1]);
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

describe("watchForMuseSession, how often it looks", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("looks twice a second at first, then every 3 seconds, and every 10 without a terminal", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    const looked = vi.spyOn(museSession, "museLogsIn").mockResolvedValue(new Map());
    const looksIn = async (ms: number): Promise<number> => {
      const before = looked.mock.calls.length;
      await vi.advanceTimersByTimeAsync(ms);
      return looked.mock.calls.length - before;
    };
    let hasTerminal = true;
    let isCancelled = false;
    const look = watchForMuseSession(WS, new Set(), opts(new Set(), { hasTerminal: () => hasTerminal, isCancelled: () => isCancelled }));
    // After the first, which is made at once.
    expect(await looksIn(15_000)).toBe(30);
    expect([await looksIn(2999), await looksIn(1), await looksIn(2999)]).toEqual([0, 1, 0]);
    hasTerminal = false;
    expect([await looksIn(1), await looksIn(9999), await looksIn(1)]).toEqual([1, 0, 1]);
    isCancelled = true;
    expect(await looksIn(20_000)).toBe(0);
    expect(await look).toBeNull();
  });
});

it("lists the sessions of a workspace alone, with a log that is not known as null", async () => {
  addSession("a", WS);
  addSession("b", OTHER_WS);
  withDb((db) => db.prepare("INSERT INTO sessions (session_id, workspace_root) VALUES (?, ?)").run("c", WS));
  expect([...(await museSession.museLogsIn(WS))]).toEqual([
    ["a", path.join(home, "a.jsonl")],
    ["c", null],
  ]);
});
