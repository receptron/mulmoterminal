// @vitest-environment node
// The issue queue (#4308): what must not happen is an issue started that nobody asked for, one started twice, one lost
// over a restart, or more implementers than the limit.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { QueuedIssue } from "../../../common/issueQueue.js";
import type { IssueFacts } from "../../../server/git/issue-facts.js";
import type { BranchPr } from "../../../server/git/pr-of-branch.js";
import { createIssueQueue, type IssueQueueDeps, type IssueQueueOnHost } from "../../../server/queue/issue-queue.js";
import { MAX_FAILED_STARTS } from "../../../server/queue/queue-rules.js";
import { closeImplementer } from "../../../server/routes/issue-session-close.js";
import { createIssueStarter, type IssueSessionRouteDeps, type IssueStarter } from "../../../server/routes/issue-session-routes.js";
import { watchIssueSessions } from "../../../server/routes/issue-session-watch.js";
import type { IssueSession, StartRequest } from "../../../server/routes/issueSessions.js";
import { ENDED_UNREADABLE_PASSES, PR_UNREADABLE } from "../../../server/routes/issueSessionWatch.js";

const USER = "user-cell";
const NOW = 1_790_000_000_000;
const INSIDE: IssueFacts = { title: "Fix it", isOpen: true, isPullRequest: false, isFromInside: true, createdAtMs: NOW - 1000 };
const OTHER: IssueSession = {
  ...{ session: "other", parent: USER, repo: "o/r", issue: 99, agent: "claude", worktree: "/wt/99", branch: null },
  ...{ startedAtMs: NOW, finished: null, blockedTold: false, prUnreadable: 0 },
};
const ask = (issue: number, repo = "o/r"): StartRequest => ({ repo, issue, agent: "claude" });

let disk: unknown;
let facts: Map<number, IssueFacts | null>;
let sessions: Map<string, IssueSession>;
let running: Set<string>;
let children: Set<string>;
let pr: BranchPr | null | typeof PR_UNREADABLE;
let limit: number;
let canLook: boolean;
let failure: string | null;
let isSavable: boolean;
let now: number;
let queue: IssueQueueOnHost;
let starter: IssueStarter;
let refusal: string | null;
const spawn = vi.fn<IssueSessionRouteDeps["spawn"]>();
const recordSpawn = vi.fn<IssueQueueDeps["recordSpawn"]>();
const told = vi.fn<(parent: string, text: string) => void>();
const removeWorktree = vi.fn<(worktree: string) => void>();

const isRunning = (session: string): boolean => running.has(session);
const prOf = async (): Promise<typeof pr> => pr;

/** The queue of a server that starts now, on what the disk holds, with the starter it has there. */
function server(): IssueQueueOnHost {
  const made: IssueQueueOnHost = createIssueQueue({
    file: {
      read: async () => structuredClone(disk),
      write: async (records) => {
        if (!isSavable) throw new Error("no space");
        disk = structuredClone(records);
      },
    },
    sessions,
    starter: () => starter,
    factsOf: async (_repo, issue) => facts.get(issue) ?? null,
    prOf,
    lookAtSessions: async () => canLook,
    isRunning,
    isStartedByAnother: async (session) => children.has(session),
    recordSpawn,
    repoRefusal: async (repo) => (repo === "o/none" ? "o/none has no clone" : refusal),
    now: () => now,
  });
  starter = createIssueStarter({
    sessions,
    isRunning,
    isGitHub: () => true,
    limit: () => limit,
    cloneOf: async () => "/clone",
    startWork: async (_repo, issue, _dir, spawnSeeded) => {
      if (failure !== null) return { ok: false, reason: "worktree-failed", detail: failure };
      const worktree = `/wt/${issue}`;
      return { ok: true, outcome: "created", worktree, branch: `issue/${issue}`, ...(await spawnSeeded(worktree, "")) };
    },
    spawn,
    recordSpawn: (child) => children.add(child),
    markVisible: () => undefined,
    records: made,
    now: () => now,
  });
  return made;
}

/** One look of the watch over the implementers. */
const watched = (): Promise<void> =>
  watchIssueSessions({
    sessions,
    isRunning,
    prOf,
    blocked: async () => false,
    deliver: async (parent, text) => told(parent, text),
    tellHeld: async () => undefined,
    noteEnded: queue.noteEnded,
    closeFinished: async (entry) => {
      const close = (session: string): boolean => {
        running.delete(session);
        return true;
      };
      const result = await closeImplementer(
        {
          ...{ sessions, loops: new Map(), close, dropWorkspace: async () => undefined },
          removeWorktree: async (worktree) => {
            removeWorktree(worktree);
            return { removed: true };
          },
        },
        entry,
      );
      return JSON.stringify(result);
    },
  });

async function startedBy(request: StartRequest, parent: string | null): Promise<IssueSession> {
  const entry = await starter.start(request, parent);
  if (typeof entry === "string") throw new Error(entry);
  return entry;
}

const saved = (): QueuedIssue[] => disk as QueuedIssue[];
const stateOf = (issue: number): string | undefined => saved().find((item) => item.issue === issue)?.state;
const heldAs = (issue: number): string | null | undefined => saved().find((item) => item.issue === issue)?.held;
const startedIssues = (): number[] => spawn.mock.calls.map(([, cwd]) => Number(cwd.split("/").at(-1)));
const settled = async (): Promise<void> => {
  await queue.pass();
  await queue.idle();
};
/** What a server does on its own: it takes up what ran before it, looks at each implementer, and passes over the queue. */
const looked = async (): Promise<void> => {
  await queue.notReady();
  await watched();
  await settled();
};
const restart = (): void => {
  sessions.clear();
  queue = server();
};

beforeEach(() => {
  disk = null;
  facts = new Map([7, 8, 9].map((issue) => [issue, INSIDE]));
  sessions = new Map();
  running = new Set([USER]);
  children = new Set();
  [pr, limit, canLook, failure, isSavable, now] = [null, 1, true, null, true, NOW];
  refusal = null;
  spawn.mockReset().mockImplementation(async (agent, cwd) => {
    const issue = cwd.split("/").at(-1);
    const sessionId = [`s-${issue}`, `s-${issue}-again`].find((id) => !running.has(id) && !children.has(id)) ?? "";
    running.add(sessionId);
    return { sessionId, agent, seedRuns: true };
  });
  [recordSpawn, told, removeWorktree].forEach((fn) => fn.mockReset());
  queue = server();
});

describe("what enters", () => {
  it("starts what the user asks for, up to the limit, and the next one once a place is free", async () => {
    expect(await queue.add(ask(7), USER)).toContain("is in the queue");
    now += 1;
    await queue.add(ask(8), USER);
    await settled();
    expect(saved().map(({ title }) => title)).toEqual(["Fix it", "Fix it"]);
    expect(startedIssues()).toEqual([7]);
    expect(sessions.get("s-7")?.parent).toBeNull();
    expect([stateOf(7), stateOf(8)]).toEqual(["running", "queued"]);
    pr = { number: 3, state: "MERGED" };
    await watched();
    pr = null;
    await settled();
    expect(startedIssues()).toEqual([7, 8]);
    expect(stateOf(7)).toBe("done");
  });

  it.each([
    ["GitHub does not say what it is", null, "did not say"],
    ["it is a pull request", { ...INSIDE, isPullRequest: true }, "pull request"],
    ["it is closed", { ...INSIDE, isOpen: false }, "closed"],
  ])("takes nothing when %s", async (_what, known, said) => {
    facts.set(7, known);
    expect(await queue.add(ask(7), USER)).toContain(said);
    expect(await queue.list()).toContain("empty");
  });

  it("takes nothing for a repository whose implementer could not get to a merge", async () => {
    expect(await queue.add(ask(7, "o/none"), USER)).toContain("no clone");
    expect(await queue.list()).toContain("empty");
  });

  it("holds one written by somebody outside, whoever asks, and does not start it", async () => {
    facts.set(7, { ...INSIDE, isFromInside: false });
    expect(await queue.add(ask(7), USER)).toContain("held for the user");
    await settled();
    expect(spawn).not.toHaveBeenCalled();
    expect(heldAs(7)).toBe("outsider");
    expect(await queue.add(ask(7), USER)).toContain("held for the user");
    expect(heldAs(7)).toBe("outsider");
  });

  it("takes from an implementer only what was written after its work began, with where it came from", async () => {
    await queue.add(ask(7), USER);
    await settled();
    facts.set(8, { ...INSIDE, createdAtMs: NOW - 1 });
    expect(await queue.add(ask(8), "s-7")).toContain("older than your work");
    facts.set(9, { ...INSIDE, createdAtMs: NOW });
    expect(await queue.add(ask(9), "s-7")).toContain("is in the queue");
    await queue.idle();
    expect(saved().map(({ issue, from }) => [issue, from])).toEqual([
      [7, null],
      [9, "o/r#7"],
    ]);
  });

  it("counts from when the work on it first began, also when its implementer was started again", async () => {
    await startedBy(ask(7), USER);
    running.delete("s-7");
    now += 5000;
    await startedBy(ask(7), USER);
    facts.set(8, { ...INSIDE, createdAtMs: NOW + 1000 });
    expect(await queue.add(ask(8), "s-7-again")).toContain("is in the queue");
  });

  it("counts an issue written within the second the work began in, since GitHub tells no more", async () => {
    now = NOW + 900;
    await startedBy(ask(7), USER);
    facts.set(8, { ...INSIDE, createdAtMs: NOW });
    expect(await queue.add(ask(8), "s-7")).toContain("is in the queue");
  });

  it.each<[string, () => Promise<unknown>]>([
    ["whose pull request was closed", async () => ((pr = { number: 3, state: "CLOSED" }), await watched())],
    ["whose pull request was merged", async () => ((pr = { number: 3, state: "MERGED" }), await watched())],
    ["whose session had ended and was opened again", async () => (running.delete("s-7"), await watched(), await settled(), running.add("s-7"))],
  ])("takes nothing as the user's word from an implementer %s", async (_what, given) => {
    await startedBy(ask(7), USER);
    await given();
    expect(await queue.add(ask(8), "s-7")).toContain("Only the user's own terminal");
    expect(await queue.drop(ask(7), "s-7")).toContain("Only the user's own terminal");
  });

  it("takes nothing from another session a session started, such as a reviewer", async () => {
    children.add("reviewer");
    expect(await queue.add(ask(7), "reviewer")).toContain("Only the user's own terminal");
    expect(await queue.list()).toContain("empty");
  });

  it("says when it could not be saved, and keeps nothing", async () => {
    isSavable = false;
    await expect(queue.add(ask(7), USER)).rejects.toThrow("no space");
    isSavable = true;
    expect(await queue.list()).toContain("empty");
    expect(spawn).not.toHaveBeenCalled();
  });

  it("knows a repository in whatever case it is written", async () => {
    limit = 0;
    await queue.add(ask(7), USER);
    expect(await queue.add(ask(7, "O/R"), USER)).toContain("already");
  });
});

describe("a start", () => {
  it("is tried a few times, then left to the user with the reason", async () => {
    failure = "no worktree could be cut";
    await queue.add(ask(7), USER);
    await settled();
    for (let pass = 1; pass < MAX_FAILED_STARTS; pass += 1) await settled();
    failure = null;
    await settled();
    expect(spawn).not.toHaveBeenCalled();
    expect(heldAs(7)).toBe("start-failed");
    expect(await queue.list()).toContain("no worktree could be cut");
  });

  it("waits while GitHub does not answer, without counting as failed, and lets the next one go first", async () => {
    limit = 0;
    await queue.add(ask(7), USER);
    now += 1;
    await queue.add(ask(8), USER);
    await settled();
    [limit, facts] = [1, new Map([[8, INSIDE]])];
    await settled();
    expect(startedIssues()).toEqual([8]);
    expect(stateOf(7)).toBe("queued");
  });

  it("is not made for one closed since, or for one that is worked on already", async () => {
    limit = 0;
    await queue.add(ask(7), USER);
    await queue.add(ask(8), USER);
    await settled();
    facts.set(7, { ...INSIDE, isOpen: false });
    facts.set(8, INSIDE);
    limit = 1;
    await startedBy(ask(8), USER);
    spawn.mockClear();
    limit = 5;
    await settled();
    expect(spawn).not.toHaveBeenCalled();
    expect([stateOf(7), stateOf(8)]).toEqual(["done", "running"]);
    facts.set(9, INSIDE);
    await queue.add(ask(9), USER);
    await settled();
    expect(startedIssues()).toEqual([9]);
  });

  it("is made at once for one that was just added, without waiting for the next pass", async () => {
    await queue.add(ask(7), USER);
    await vi.waitFor(() => expect(startedIssues()).toEqual([7]));
  });

  it("gives its turn back, without counting as failed, when its place was taken while its issue was read", async () => {
    limit = 0;
    await queue.add(ask(7), USER);
    await settled();
    limit = 1;
    facts.get = () => {
      sessions.set("other", { ...OTHER });
      running.add("other");
      return INSIDE;
    };
    await settled();
    expect(spawn).not.toHaveBeenCalled();
    expect(saved()[0]).toMatchObject({ state: "queued", failedStarts: 0, detail: null });
  });

  it("does not ask GitHub about what waits while no place is free", async () => {
    limit = 0;
    await queue.add(ask(7), USER);
    const asked = vi.spyOn(facts, "get");
    await settled();
    expect(asked).not.toHaveBeenCalled();
  });

  it("is saved before it is made, and is not made when it cannot be saved", async () => {
    limit = 0;
    await queue.add(ask(7), USER);
    await settled();
    [limit, isSavable] = [1, false];
    await settled();
    expect(spawn).not.toHaveBeenCalled();
    isSavable = true;
    spawn.mockImplementationOnce(async (agent) => {
      expect(stateOf(7)).toBe("starting");
      return { sessionId: "s-7", agent, seedRuns: true };
    });
    await settled();
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(stateOf(7)).toBe("running");
  });

  it.each<[string, () => unknown, string, string]>([
    ["is somebody outside's now", () => facts.set(7, { ...INSIDE, isFromInside: false }), "held", "outsider"],
    ["is a pull request", () => facts.set(7, { ...INSIDE, isPullRequest: true }), "held", "start-failed"],
  ])("is not made for one that %s", async (_what, given, state, held) => {
    limit = 0;
    await queue.add(ask(7), USER);
    await settled();
    given();
    limit = 1;
    await settled();
    expect(spawn).not.toHaveBeenCalled();
    expect([stateOf(7), heldAs(7)]).toEqual([state, held]);
  });

  it("is made for one the user let start though somebody outside wrote it, also after a restart", async () => {
    facts.set(7, { ...INSIDE, isFromInside: false });
    limit = 0;
    await queue.add(ask(7), USER);
    expect(await queue.startHeld(ask(7, "O/R"))).toBe(true);
    expect(await queue.startHeld(ask(7))).toBe(false);
    await settled();
    limit = 1;
    restart();
    await settled();
    expect(startedIssues()).toEqual([7]);
    expect(await queue.items()).toMatchObject([{ issue: 7, title: "Fix it", state: "running" }]);
  });

  it("is tried afresh, and at once, for one the user starts again after it failed for good", async () => {
    failure = "disk full";
    await queue.add(ask(7), USER);
    for (let pass = 0; pass <= MAX_FAILED_STARTS; pass += 1) await settled();
    expect(heldAs(7)).toBe("start-failed");
    failure = null;
    await queue.startHeld(ask(7));
    await vi.waitFor(() => expect(startedIssues()).toEqual([7]));
    await queue.idle();
    expect(saved()).toMatchObject([{ state: "running", held: null, detail: null, failedStarts: 0 }]);
  });

  it("is not made once its repository lost what an implementer needs, and says why", async () => {
    limit = 0;
    await queue.add(ask(7), USER);
    await settled();
    [limit, refusal] = [1, "o/r declares no reviewer"];
    await settled();
    expect(spawn).not.toHaveBeenCalled();
    expect(saved()[0]).toMatchObject({ failedStarts: 1, detail: "o/r declares no reviewer" });
  });

  it("asked for while the server stops is not made, and the one under way is saved first", async () => {
    limit = 5;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    spawn.mockImplementationOnce(async (agent) => {
      await gate;
      return { sessionId: "s-7", agent, seedRuns: true };
    });
    await queue.add(ask(7), USER);
    now += 1;
    await queue.add(ask(8), USER);
    await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(1));
    const asked = vi.spyOn(facts, "get");
    const stopped = queue.stop();
    release();
    await stopped;
    expect([stateOf(7), stateOf(8)]).toEqual(["running", "queued"]);
    expect(asked).not.toHaveBeenCalled();
    expect(await starter.start(ask(9), USER)).toContain("stopping");
  });

  it("is not made while nothing says which sessions run", async () => {
    canLook = false;
    await queue.add(ask(7), USER);
    await settled();
    expect(spawn).not.toHaveBeenCalled();
  });
});

describe("after a restart of the server", () => {
  beforeEach(async () => {
    running.add("dispatcher");
    await startedBy(ask(7), "dispatcher");
    await queue.idle();
    spawn.mockClear();
    restart();
  });

  it("follows an implementer that still runs, for the session that started it", async () => {
    await settled();
    expect(sessions.get("s-7")).toMatchObject({ parent: "dispatcher", repo: "o/r", issue: 7, branch: "issue/7", worktree: "/wt/7", finished: null });
    expect(recordSpawn).toHaveBeenCalledWith("s-7", "dispatcher");
    await queue.add(ask(8), USER);
    await settled();
    expect(spawn).not.toHaveBeenCalled(); // it holds the one place
  });

  it.each<[string, BranchPr | null | typeof PR_UNREADABLE, string, string | null]>([
    ["merged", { number: 3, state: "MERGED" }, "done", null],
    ["closed", { number: 3, state: "CLOSED" }, "held", "closed-unmerged"],
    ["still open", { number: 3, state: "OPEN" }, "held", "session-ended"],
    ["not there", null, "held", "session-ended"],
    ["unreadable", PR_UNREADABLE, "running", null],
  ])("reads from its pull request, %s, what became of one that no longer runs", async (_what, found, state, held) => {
    running.delete("s-7");
    pr = found;
    await looked();
    expect([stateOf(7), heldAs(7)]).toEqual([state, held]);
  });

  it("follows one again that the user opened again after it had ended", async () => {
    running.delete("s-7");
    await looked();
    expect(heldAs(7)).toBe("session-ended");
    running.add("s-7");
    await settled();
    expect(stateOf(7)).toBe("running");
    expect(sessions.get("s-7")?.finished).toBeNull();
  });

  it("starts nothing, for startIssueSession either, before it knows which implementers still run", async () => {
    canLook = false;
    expect(await starter.start(ask(8), USER)).toContain("cannot tell yet");
    canLook = true;
    expect(await starter.start(ask(8), USER)).toContain("maxIssueSessions");
    expect(sessions.get("s-7")?.finished).toBeNull();
    expect(spawn).not.toHaveBeenCalled();
  });

  it("cleans up after one that was merged while the server was down, and tells its starter", async () => {
    running.delete("s-7");
    pr = { number: 3, state: "MERGED" };
    await queue.notReady();
    await watched();
    await queue.idle();
    expect(stateOf(7)).toBe("done");
    expect(removeWorktree).toHaveBeenCalledWith("/wt/7");
    expect(told).toHaveBeenCalledWith("dispatcher", expect.stringContaining("was merged"));
  });

  it("sees a merge GitHub could not tell of for long, and still cleans up", async () => {
    running.delete("s-7");
    pr = PR_UNREADABLE;
    await queue.notReady();
    for (let look = 0; look < ENDED_UNREADABLE_PASSES; look += 1) await watched();
    expect(sessions.get("s-7")?.finished).toBe("ended");
    await settled();
    expect(stateOf(7)).toBe("running");
    pr = { number: 3, state: "MERGED" };
    await settled();
    await watched();
    await queue.idle();
    expect(stateOf(7)).toBe("done");
    expect(removeWorktree).toHaveBeenCalledTimes(1);
  });

  it("follows none again whose return could not be saved", async () => {
    running.delete("s-7");
    await looked();
    expect(heldAs(7)).toBe("session-ended");
    sessions.clear();
    isSavable = false;
    running.add("s-7");
    await settled();
    expect(sessions.size).toBe(0);
  });

  it("leaves one to the user that was being started, since an agent may be in its worktree", async () => {
    disk = saved().map((item) => ({ ...item, state: "starting", run: null }));
    restart();
    await settled();
    expect(spawn).not.toHaveBeenCalled();
    expect(await queue.list()).toContain("stopped while it was being started");
  });

  it("goes on with what waited", async () => {
    limit = 0;
    await queue.add(ask(8), USER);
    await settled();
    limit = 2;
    restart();
    await settled();
    expect(startedIssues()).toEqual([8]);
  });
});

describe("the end of an implementer", () => {
  it("is left to its close while that goes on, and an earlier one's says nothing about the next", async () => {
    const first = await startedBy(ask(7), USER);
    sessions.delete("s-7");
    await settled();
    expect(stateOf(7)).toBe("running");
    expect(sessions.has("s-7")).toBe(false);
    running.delete("s-7");
    await startedBy(ask(7), USER);
    queue.noteEnded(first, "merged");
    await queue.idle();
    expect(stateOf(7)).toBe("running");
  });
});

describe("taking one out", () => {
  it("is never followed again after, whenever in a pass it is taken out", async () => {
    const MOMENTS = 80;
    let outFirst = 0;
    for (let moment = 0; moment < MOMENTS; moment += 1) {
      sessions.clear();
      [children, running, disk] = [new Set(), new Set([USER]), null];
      queue = server();
      await startedBy(ask(7), USER);
      running.delete("s-7");
      await looked();
      sessions.clear();
      running.add("s-7");
      const passing = queue.pass();
      for (let tick = 0; tick < moment; tick += 1) await Promise.resolve();
      const answer = await queue.drop(ask(7), USER);
      await passing;
      const isOut = answer.includes("out of the queue");
      if (isOut) outFirst += 1;
      expect(sessions.has("s-7")).toBe(!isOut);
    }
    expect(outFirst).toBeGreaterThan(0);
    expect(outFirst).toBeLessThan(MOMENTS);
  });

  it("is the user's to do, and not for one at work", async () => {
    limit = 0;
    await queue.add(ask(7), USER);
    children.add("reviewer");
    expect(await queue.drop(ask(7), "reviewer")).toContain("Only the user's own terminal");
    expect(await queue.drop(ask(9), USER)).toContain("not in the queue");
    expect(await queue.drop(ask(7), USER)).toContain("out of the queue");
    expect(await queue.list()).toContain("empty");
    limit = 1;
    await startedBy(ask(8), USER);
    expect(await queue.drop(ask(8), USER)).toContain("being worked on");
    expect([await queue.startHeld(ask(8)), await queue.takeOut(ask(8)), await queue.takeOut(ask(9))]).toEqual([false, false, false]);
    facts.set(7, { ...INSIDE, isFromInside: false });
    await queue.add(ask(7), USER);
    expect(await queue.takeOut(ask(7))).toBe(true);
    expect((await queue.items()).map(({ issue }) => issue)).toEqual([8]);
  });

  it("while its facts were read keeps it from being started", async () => {
    limit = 0;
    await queue.add(ask(7), USER);
    await settled();
    limit = 1;
    const dropped: Promise<string>[] = [];
    facts.get = () => {
      dropped.push(queue.drop(ask(7), USER));
      return INSIDE;
    };
    await settled();
    expect(await dropped[0]).toContain("out of the queue");
    expect(spawn).not.toHaveBeenCalled();
  });
});

it("keeps the newest of what is done", async () => {
  disk = Array.from({ length: 60 }, (_, index) => ({
    ...{ repo: "o/r", issue: index + 1, agent: "claude", from: null, queuedAtMs: index, state: "done", beganAtMs: null },
    ...{ title: null, isApproved: false, failedStarts: 0, run: null, held: null, detail: null },
  }));
  await settled();
  expect(saved()).toHaveLength(50);
  expect(saved()[0]?.issue).toBe(11);
});
