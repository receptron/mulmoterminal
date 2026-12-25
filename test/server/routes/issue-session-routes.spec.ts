// @vitest-environment node
// startIssueSession (#3413): what must not happen is an implementer past the limit, two for one issue,
// one in a clone the server did not resolve, or one the caller cannot address afterwards.
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Express } from "express";
import { implementerSpawn, mountIssueSessionRoutes, type IssueSessionRouteDeps, type IssueStarter } from "../../../server/routes/issue-session-routes.js";
import type { IssueSession } from "../../../server/routes/issueSessions.js";
import type { StartClaim, StartRecords } from "../../../server/queue/start-claims.js";
import type { QueuedIssue } from "../../../common/issueQueue.js";
import type { SpawnedSession, SpawnSeeded, StartIssueWorkResult } from "../../../server/git/issue-work.js";
import { SESSION_HEADER } from "../../../server/backends/files/presentPathRoot.js";

const PARENT = "0b7d2c1e-1111-4222-8333-944455556666";
const BODY = { repo: "owner/repo", issue: 7 };

interface Req {
  body: unknown;
  get(name: string): string | undefined;
}
type Handler = (req: Req, res: { json: (body: { message?: string; jsonData?: { chatId: string } }) => void }) => unknown;

let sessions: Map<string, IssueSession>;
let running: Set<string>;
let limit: number;
let clone: string | null;
let work: (spawnSeeded: SpawnSeeded) => Promise<StartIssueWorkResult & Partial<SpawnedSession>>;
let nextId: number;
let reviewless: string | null;
let isReused: boolean;
const STARTED_AT_MS = 1_790_000_000_000;
let clock_ms = STARTED_AT_MS;
const spawn = vi.fn<IssueSessionRouteDeps["spawn"]>();
const recordSpawn = vi.fn<IssueSessionRouteDeps["recordSpawn"]>();
const markVisible = vi.fn<IssueSessionRouteDeps["markVisible"]>();
const starting = vi.fn<StartClaim["starting"]>();
const assigned = vi.fn<StartClaim["assigned"]>();
const started = vi.fn<StartClaim["started"]>();
const failed = vi.fn<StartClaim["failed"]>();
const notReady = vi.fn<StartRecords["notReady"]>();
const claim = vi.fn<StartRecords["claim"]>();
const startWork = vi.fn<IssueSessionRouteDeps["startWork"]>();

function mounted(): { handler: Handler | undefined; starter: IssueStarter } {
  let handler: Handler | undefined;
  const app = { post: (_path: string, h: Handler) => (handler = h) } as unknown as Express;
  const issueStarter = mountIssueSessionRoutes(app, {
    sessions,
    leaving: new Map(),
    isRunning: (session) => running.has(session),
    isGitHub: (repo) => !repo.startsWith("gitlab.com/"),
    limit: () => limit,
    cloneOf: async () => clone,
    reviewRefusal: () => reviewless,
    newSessionId: () => `s-${nextId + 1}`,
    now: () => clock_ms,
    startWork,
    spawn,
    recordSpawn,
    markVisible,
    records: { notReady, claim, workOf: async () => undefined },
  });
  return { handler, starter: issueStarter };
}

const starter = (): IssueStarter => mounted().starter;

function route(): Handler {
  const { handler } = mounted();
  if (!handler) throw new Error("route not mounted");
  return handler;
}

const req = (body: unknown, caller: string | null = PARENT): Req => ({
  body,
  get: (name) => (name.toLowerCase() === SESSION_HEADER ? (caller ?? undefined) : undefined),
});

async function call(handler: Handler, request: Req): Promise<{ message: string; chatId: string | undefined }> {
  let answer: { message: string; chatId: string | undefined } = { message: "", chatId: undefined };
  await handler(request, { json: (body) => (answer = { message: body.message ?? "", chatId: body.jsonData?.chatId }) });
  return answer;
}

/** A fresh worktree per issue, seeded through the spawn the route hands over. */
const freshWorktree = async (spawnSeeded: SpawnSeeded) => {
  const spawned = await spawnSeeded("/wt/7", "the issue text", "issue/7-thing", isReused);
  return { ok: true, outcome: "created" as const, worktree: "/wt/7", branch: "issue/7-thing", ...spawned };
};

beforeEach(() => {
  sessions = new Map();
  running = new Set([PARENT]);
  limit = 2;
  clone = "/repo";
  [nextId, reviewless, isReused] = [0, null, false];
  work = freshWorktree;
  spawn.mockReset();
  spawn.mockImplementation(async (agent, _cwd, _seed, sessionId) => {
    nextId += 1;
    running.add(sessionId);
    return { sessionId, agent, seedRuns: true };
  });
  recordSpawn.mockReset();
  markVisible.mockReset();
  [starting, assigned, started, failed].forEach((fn) => fn.mockReset().mockResolvedValue(undefined));
  notReady.mockReset().mockResolvedValue(null);
  claim.mockReset().mockResolvedValue({ starting, assigned, started, failed });
  clock_ms = STARTED_AT_MS;
  startWork.mockReset();
  startWork.mockImplementation(async (_repo, _issue, _dir, spawnSeeded) => work(spawnSeeded));
});

describe("startIssueSession", () => {
  it("starts the implementer in the issue's worktree with the skill seed, visible and addressable by the caller", async () => {
    const answer = await call(route(), req({ ...BODY, agent: "codex" }));
    expect(answer.chatId).toBe("s-1");
    expect(answer.message).toContain("1 of 2");
    expect(startWork).toHaveBeenCalledWith("owner/repo", 7, "/repo", expect.any(Function), { title: null, isLetGo: false, earlier: null });
    const [agent, cwd, seed] = spawn.mock.calls[0] ?? [];
    expect([agent, cwd]).toEqual(["codex", "/wt/7"]);
    expect(seed).toContain("mulmoterminal-issue-to-merge");
    expect(seed).not.toBe("the issue text");
    expect(seed).not.toContain("was there before you");
    expect(recordSpawn).toHaveBeenCalledWith("s-1", PARENT);
    expect(markVisible).toHaveBeenCalledWith("s-1", "codex", true);
    expect(sessions.get("s-1")).toMatchObject({ parent: PARENT, repo: "owner/repo", issue: 7, branch: "issue/7-thing", worktree: "/wt/7" });
    expect(sessions.get("s-1")?.startedAtMs).toBe(STARTED_AT_MS);
    expect(started).toHaveBeenCalledWith(sessions.get("s-1"), null);
    expect([starting.mock.calls[0]?.[0].isAssigned, assigned.mock.calls]).toEqual([false, []]);
    spawn.mock.calls[0]?.[4]();
    expect(assigned.mock.calls).toEqual([["s-1"]]);
  });

  // #3440: finding or cutting the worktree takes time, and an earlier attempt's PR may close meanwhile.
  it("records the start as the moment the agent is spawned, not the moment the request arrived", async () => {
    startWork.mockImplementationOnce(async (_repo, _issue, _dir, spawnSeeded) => {
      clock_ms += 5000;
      return work(spawnSeeded);
    });
    await call(route(), req(BODY));
    expect(sessions.get("s-1")?.startedAtMs).toBe(STARTED_AT_MS + 5000);
  });

  it("refuses a call without a caller, or with a bad request, before touching anything", async () => {
    expect((await call(route(), req(BODY, null))).message).toContain("only from a MulmoTerminal terminal");
    expect((await call(route(), req({ ...BODY, agent: "grok" }))).message).toContain("agent");
    expect(startWork).not.toHaveBeenCalled();
  });

  it("refuses at the limit, and starts again once the end of an implementer is written down", async () => {
    const handler = route();
    await call(handler, req({ ...BODY, issue: 7 }));
    await call(handler, req({ ...BODY, issue: 8 }));
    expect((await call(handler, req({ ...BODY, issue: 9 }))).message).toContain("maxIssueSessions");
    expect(spawn).toHaveBeenCalledTimes(2);
    running.delete("s-1");
    // It may be opened again until then.
    expect((await call(handler, req({ ...BODY, issue: 9 }))).message).toContain("maxIssueSessions");
    const [stopped] = sessions.values();
    if (stopped) stopped.finished = "ended";
    expect((await call(handler, req({ ...BODY, issue: 9 }))).chatId).toBe("s-3");
  });

  it("reads the limit at each start", async () => {
    const handler = route();
    limit = 1;
    await call(handler, req({ ...BODY, issue: 7 }));
    expect((await call(handler, req({ ...BODY, issue: 8 }))).message).toContain("(1)");
    limit = 2;
    expect((await call(handler, req({ ...BODY, issue: 8 }))).chatId).toBe("s-2");
  });

  // The place is claimed before the clone lookup and the worktree, so two that arrive together cannot both pass.
  it("counts starts still in flight against the limit", async () => {
    limit = 1;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    work = async (spawnSeeded) => {
      await gate;
      return freshWorktree(spawnSeeded);
    };
    const handler = route();
    const first = call(handler, req({ ...BODY, issue: 7 }));
    expect((await call(handler, req({ ...BODY, issue: 8 }))).message).toContain("maxIssueSessions");
    limit = 2;
    expect((await call(handler, req({ ...BODY, repo: "Owner/Repo", issue: 7 }))).message).toContain("is being started already");
    release();
    expect((await first).chatId).toBe("s-1");
  });

  it("gives the place back when a start fails", async () => {
    limit = 1;
    const handler = route();
    work = async () => ({ ok: false, reason: "worktree-failed", detail: "not a git repo" });
    expect((await call(handler, req(BODY))).message).toContain("worktree-failed (not a git repo)");
    startWork.mockImplementationOnce(async () => {
      throw new Error("boom");
    });
    expect((await call(handler, req(BODY))).message).toContain("boom");
    work = freshWorktree;
    expect((await call(handler, req(BODY))).chatId).toBe("s-1");
  });

  it("refuses a second implementer for an issue one is still working on", async () => {
    const handler = route();
    await call(handler, req(BODY));
    expect((await call(handler, req(BODY))).message).toContain("already being worked on by session s-1");
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  it("starts one for the issue queue with no session behind it, and says so to the implementer", async () => {
    const entry = await starter().start({ ...BODY, agent: "claude" }, null);
    expect(entry).toMatchObject({ session: "s-1", parent: null });
    expect(recordSpawn).not.toHaveBeenCalled();
    expect(started).toHaveBeenCalledWith(entry, null);
    expect(spawn.mock.calls[0]?.[2]).toContain("The issue queue started you");
  });

  it("saves that it starts before it touches anything, and what came of it", async () => {
    startWork.mockImplementationOnce(async () => {
      expect(claim).toHaveBeenCalledWith(expect.objectContaining(BODY), { parent: PARENT });
      throw new Error("boom");
    });
    await call(route(), req(BODY));
    expect(failed).toHaveBeenCalledWith(expect.stringContaining("boom"));
    expect(started).not.toHaveBeenCalled();
  });

  it("writes down which session it starts, where and when, before the agent runs, and starts none that is not written down", async () => {
    starting.mockImplementationOnce(async () => expect(spawn).not.toHaveBeenCalled());
    await call(route(), req(BODY));
    const run = { session: "s-1", parent: PARENT, worktree: "/wt/7", branch: "issue/7-thing", startedAtMs: STARTED_AT_MS, isAssigned: false };
    expect(starting).toHaveBeenCalledWith(run);
    starting.mockRejectedValueOnce(new Error("no space"));
    expect((await call(route(), req({ ...BODY, issue: 8 }))).message).toContain("no space");
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  it("starts one for the queue only where it can be reviewed, and one for a session in any clone", async () => {
    reviewless = "no reviewer declared";
    const seen = { ...BODY } as unknown as QueuedIssue;
    expect(await starter().start({ ...BODY, agent: "claude" }, null, { seen, title: "Fix it" })).toBe("no reviewer declared");
    expect(failed).toHaveBeenCalledWith("no reviewer declared");
    expect(spawn).not.toHaveBeenCalled();
    expect((await call(route(), req(BODY))).chatId).toBe("s-1");
  });

  it.each<[string, () => unknown, string]>([
    ["nothing says yet which implementers run", () => notReady.mockResolvedValue("not known yet"), "not known yet"],
    ["the saved issues cannot be read", () => notReady.mockRejectedValue(new Error("disk gone")), "disk gone"],
    ["the start cannot be saved", () => claim.mockRejectedValue(new Error("no space")), "no space"],
    ["the issue left the queue meanwhile", () => claim.mockResolvedValue("not waiting any more"), "not waiting"],
  ])("starts nothing while %s, and holds no place", async (_what, given, said) => {
    limit = 1;
    const handler = route();
    given();
    expect((await call(handler, req(BODY))).message).toContain(said);
    expect(startWork).not.toHaveBeenCalled();
    notReady.mockReset().mockResolvedValue(null);
    claim.mockReset().mockResolvedValue({ starting, assigned, started, failed });
    expect((await call(handler, req(BODY))).chatId).toBe("s-1");
  });

  it("tells the implementer when the issue had its worktree before", async () => {
    isReused = true;
    await call(route(), req(BODY));
    expect(spawn.mock.calls[0]?.[2]).toContain("Go on with that work");
  });

  it("knows a repository by one name, however it is written", async () => {
    const handler = route();
    await call(handler, req({ repo: "github.com/owner/repo", issue: 7 }));
    expect(startWork).toHaveBeenCalledWith("owner/repo", 7, "/repo", expect.any(Function), { title: null, isLetGo: false, earlier: null });
    expect((await call(handler, req(BODY))).message).toContain("already being worked on");
  });

  it("refuses a repository that is not on GitHub", async () => {
    expect((await call(route(), req({ repo: "gitlab.com/group/project", issue: 7 }))).message).toContain("not a GitHub repository");
    expect(startWork).not.toHaveBeenCalled();
  });

  it("refuses a repository with no clone here", async () => {
    clone = null;
    expect((await call(route(), req(BODY))).message).toContain("no clone configured");
    expect(startWork).not.toHaveBeenCalled();
  });

  // That session was not started with the review tools, and its input box is the user's.
  it("refuses a worktree whose session is already there, and records nothing", async () => {
    work = async () => ({ ok: true, outcome: "resumed", sessionId: "user-session", agent: "claude", seedRuns: false, worktree: "/wt/7" });
    expect((await call(route(), req(BODY))).message).toContain("already has session user-session");
    expect(sessions.size).toBe(0);
    expect(recordSpawn).not.toHaveBeenCalled();
    expect(markVisible).not.toHaveBeenCalled();
  });
});

it("says of a worktree whose implementer had stopped to open its conversation again, and of one at work that it is", async () => {
  work = async () => ({ ok: true, outcome: "resumed", sessionId: "s-7", agent: "claude", seedRuns: false, worktree: "/wt/7" });
  // Under another issue: one on this very issue is refused before its worktree is looked at.
  const known = {
    session: "s-7",
    parent: PARENT,
    repo: "owner/other",
    issue: 9,
    agent: "claude",
    worktree: "/wt/7",
    branch: "issue/7",
    startedAtMs: 0,
  } as const;
  sessions.set("s-7", { ...known, finished: "ended", blockedTold: false, prUnreadable: 0 });
  expect((await call(route(), req(BODY))).message).toContain("open that conversation again");
  sessions.set("s-7", { ...known, finished: null, blockedTold: false, prUnreadable: 0 });
  expect((await call(route(), req(BODY))).message).toContain("already being worked on by session s-7");
});

// The wiring app-routes uses: without `allTools` the implementer is a project cell, and the review
// loop's tools never reach it.
describe("implementerSpawn", () => {
  it("runs the seed at once, on the default login, with every GUI tool, the network, no approval prompts and the worktree's git metadata", async () => {
    const spawnIssueSession = vi.fn(async () => ({ sessionId: "s-1", agent: "codex" as const, seedRuns: true }));
    const gitRootsOf = vi.fn(async (cwd: string) => [`${cwd}.git`]);
    const onSeedSent = (): void => undefined;
    await implementerSpawn(spawnIssueSession, gitRootsOf)("codex", "/wt/7", "the seed", "s-1", onSeedSent);
    expect(spawnIssueSession).toHaveBeenCalledWith("codex", "/wt/7", "the seed", true, null, {
      sessionId: "s-1",
      onSeedSent,
      allTools: true,
      networkAccess: true,
      neverAsk: true,
      alone: true,
      writableRoots: ["/wt/7.git"],
    });
  });
});
