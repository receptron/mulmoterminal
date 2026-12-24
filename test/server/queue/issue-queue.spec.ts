// @vitest-environment node
// The issue queue (#4308): what must not happen is an issue started that nobody asked for, one started twice, one lost
// over a restart, or more implementers than the limit.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { QueuedIssue } from "../../../common/issueQueue.js";
import type { IssueFacts } from "../../../server/git/issue-facts.js";
import type { BranchPr } from "../../../server/git/pr-of-branch.js";
import { createIssueQueue, type IssueQueueDeps, type IssueQueueOnHost } from "../../../server/queue/issue-queue.js";
import { MAX_FAILED_STARTS } from "../../../server/queue/queue-rules.js";
import type { IssueStarter } from "../../../server/routes/issue-session-routes.js";
import type { IssueSession, StartRequest } from "../../../server/routes/issueSessions.js";
import { PR_UNREADABLE } from "../../../server/routes/issueSessionWatch.js";

const USER = "user-cell";
const NOW = 1_790_000_000_000;
const INSIDE: IssueFacts = { title: "Fix it", isOpen: true, isPullRequest: false, isFromInside: true, createdAtMs: NOW - 1000 };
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
const start = vi.fn<IssueStarter["start"]>();
const recordSpawn = vi.fn<IssueQueueDeps["recordSpawn"]>();

const working = (): IssueSession[] => [...sessions.values()].filter((entry) => entry.finished === null && running.has(entry.session));

function implementer(request: StartRequest, parent: string | null, session: string): IssueSession {
  const { repo, issue, agent } = request;
  const entry: IssueSession = {
    ...{ session, parent, repo, issue, agent, worktree: `/wt/${issue}`, branch: `issue/${issue}` },
    ...{ startedAtMs: now, finished: null, blockedTold: false, prUnreadable: 0 },
  };
  sessions.set(session, entry);
  running.add(session);
  return entry;
}

/** The queue of a server that starts now, on what the disk holds. */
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
    starter: () => ({
      running: () => working().length,
      hasPlace: () => working().length < limit,
      atWorkOn: ({ issue }) => working().find((entry) => entry.issue === issue),
      start,
    }),
    factsOf: async (_repo, issue) => facts.get(issue) ?? null,
    prOf: async () => pr,
    lookAtSessions: async () => canLook,
    isRunning: (session) => running.has(session),
    isStartedByAnother: (session) => children.has(session),
    recordSpawn,
    repoRefusal: async (repo) => (repo === "o/none" ? "o/none has no clone" : null),
    now: () => now,
  });
  start.mockImplementation(async (request, parent) => {
    if (failure !== null) return failure;
    const entry = implementer(request, parent, `s-${request.issue}`);
    made.noteStarted(entry, null);
    return entry;
  });
  return made;
}

const saved = (): QueuedIssue[] => disk as QueuedIssue[];
const stateOf = (issue: number): string | undefined => saved().find((item) => item.issue === issue)?.state;
const heldAs = (issue: number): string | null | undefined => saved().find((item) => item.issue === issue)?.held;
const startedIssues = (): number[] => start.mock.calls.map(([request]) => request.issue);
const settled = async (): Promise<void> => {
  await queue.pass();
  await queue.idle();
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
  start.mockReset();
  recordSpawn.mockReset();
  queue = server();
});

describe("what enters", () => {
  it("starts what the user asks for, up to the limit, and the next one once a place is free", async () => {
    expect(await queue.add(ask(7), USER)).toContain("is in the queue");
    now += 1;
    await queue.add(ask(8), USER);
    await settled();
    expect(startedIssues()).toEqual([7]);
    expect(start).toHaveBeenCalledWith(ask(7), null);
    expect([stateOf(7), stateOf(8)]).toEqual(["running", "queued"]);
    const first = sessions.get("s-7");
    if (first) first.finished = "merged";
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
    expect(start).not.toHaveBeenCalled();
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
    const entry = implementer(ask(7), USER, "a");
    queue.noteStarted(entry, null);
    now += 5000;
    queue.noteStarted(implementer(ask(7), USER, "b"), null);
    await queue.idle();
    facts.set(8, { ...INSIDE, createdAtMs: NOW + 10 });
    expect(await queue.add(ask(8), "b")).toContain("is in the queue");
    expect(await queue.add(ask(9), "a")).not.toContain("older");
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
    expect(start).not.toHaveBeenCalled();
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
    for (let pass = 1; pass < MAX_FAILED_STARTS + 2; pass += 1) await settled();
    expect(start).toHaveBeenCalledTimes(MAX_FAILED_STARTS);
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

  it("is not made for one closed since, for one that is worked on already, or when it cannot be saved", async () => {
    limit = 0;
    await queue.add(ask(7), USER);
    await queue.add(ask(8), USER);
    await settled();
    facts.set(7, { ...INSIDE, isOpen: false });
    implementer(ask(8), USER, "mine");
    limit = 5;
    await settled();
    expect(start).not.toHaveBeenCalled();
    expect([stateOf(7), stateOf(8)]).toEqual(["done", "queued"]);
    running.delete("mine");
    isSavable = false;
    await settled();
    expect(start).not.toHaveBeenCalled();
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
      implementer(ask(9), USER, "other");
      return INSIDE;
    };
    await settled();
    expect(start).not.toHaveBeenCalled();
    expect(saved()[0]).toMatchObject({ state: "queued", failedStarts: 0, detail: null });
  });

  it("does not ask GitHub about what waits while no place is free", async () => {
    limit = 0;
    await queue.add(ask(7), USER);
    const asked = vi.spyOn(facts, "get");
    await settled();
    expect(asked).not.toHaveBeenCalled();
  });

  it("is not made while nothing says which sessions run", async () => {
    canLook = false;
    await queue.add(ask(7), USER);
    await settled();
    expect(start).not.toHaveBeenCalled();
  });
});

describe("after a restart of the server", () => {
  beforeEach(async () => {
    queue.noteStarted(implementer(ask(7), "dispatcher", "s-7"), null);
    await queue.idle();
    restart();
  });

  it("follows an implementer that still runs, for the session that started it", async () => {
    await settled();
    expect(sessions.get("s-7")).toMatchObject({ parent: "dispatcher", repo: "o/r", issue: 7, branch: "issue/7", worktree: "/wt/7", finished: null });
    expect(recordSpawn).toHaveBeenCalledWith("s-7", "dispatcher");
    await queue.add(ask(8), USER);
    await settled();
    expect(start).not.toHaveBeenCalled(); // it holds the one place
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
    await settled();
    expect([stateOf(7), heldAs(7)]).toEqual([state, held]);
  });

  it("follows one again that the user opened again after it had ended", async () => {
    running.delete("s-7");
    await settled();
    expect(heldAs(7)).toBe("session-ended");
    running.add("s-7");
    await settled();
    expect(stateOf(7)).toBe("running");
    expect(sessions.get("s-7")?.finished).toBeNull();
  });

  it("leaves one to the user that was being started, since an agent may be in its worktree", async () => {
    disk = saved().map((item) => ({ ...item, state: "starting", run: null }));
    restart();
    await settled();
    expect(start).not.toHaveBeenCalled();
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

describe("taking one out", () => {
  it("is the user's to do, and not for one at work", async () => {
    limit = 0;
    await queue.add(ask(7), USER);
    children.add("reviewer");
    expect(await queue.drop(ask(7), "reviewer")).toContain("Only the user's own terminal");
    expect(await queue.drop(ask(9), USER)).toContain("not in the queue");
    expect(await queue.drop(ask(7), USER)).toContain("out of the queue");
    expect(await queue.list()).toContain("empty");
    queue.noteStarted(implementer(ask(8), USER, "s-8"), null);
    expect(await queue.drop(ask(8), USER)).toContain("being worked on");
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
    expect(start).not.toHaveBeenCalled();
  });
});

it("keeps the newest of what is done", async () => {
  disk = Array.from({ length: 60 }, (_, index) => ({
    ...{ repo: "o/r", issue: index + 1, title: null, agent: "claude", from: null, queuedAtMs: index, state: "done", beganAtMs: null },
    ...{ failedStarts: 0, run: null, held: null, detail: null },
  }));
  await settled();
  expect(saved()).toHaveLength(50);
  expect(saved()[0]?.issue).toBe(11);
});
