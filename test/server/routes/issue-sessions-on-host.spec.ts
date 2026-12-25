// @vitest-environment node
// The issue queue as the server puts it together (#4308), on a home of its own, with tmux, GitHub and the agents stood in for.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Express } from "express";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PORT } from "../../../server/config/env.js";
import { SESSION_HEADER } from "../../../server/backends/files/presentPathRoot.js";
import type { ReviewLoop } from "../../../server/routes/reviewLoop.js";
import type { StartIssueWorkDeps } from "../../../server/git/issue-work.js";

const USER = "0b7d2c1e-1111-4222-8333-944455556666";
const STRANGER = "2d9f4e3a-3333-4444-8555-b66677778888";
const world = vi.hoisted(() => ({
  held: [] as string[] | null,
  /** Sessions with no agent in them any more. */
  shells: [] as string[],
  dirs: new Map<string, string[]>(),
  worktreeOf: [] as unknown[][],
  replaced: null as Error | null,
  settling: false,
  reviewSettings: {} as object | string,
  clone: "/clone" as string | null,
  occupancyOf: undefined as ((dir: string) => Promise<unknown>) | undefined,
  issue: {} as object,
  prs: [] as object[],
  prAsks: 0,
  /** GitHub answers `gh issue view`, which is asked beside the facts. */
  canView: true,
  /** What the branches are named by. */
  titles: [] as string[],
  /** How often it was asked for the facts. */
  factsAsks: 0,
  spawned: [] as unknown[][],
  /** What was typed into sessions. */
  typed: [] as unknown[][],
  savedAtSpawn: [] as unknown[],
}));
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxAgentsHeld: async () => world.held?.filter((id) => !world.shells.includes(id)) ?? null,
  tmuxAgentDirs: async () => world.dirs,
  tmuxHeldIfInstalled: async () => world.held,
  tmuxAttachedCountsAsync: async () => null,
}));
vi.mock("../../../server/git/gh.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  runGh: async (args: string[]) => {
    const [kind, what, number] = args;
    if (kind === "issue" && what === "view")
      return { ok: world.canView, stdout: JSON.stringify({ number: Number(number), title: "Fix it", body: "" }), stderr: "" };
    if (kind === "pr") world.prAsks += 1;
    else world.factsAsks += 1;
    return { ok: true, stdout: JSON.stringify(kind === "pr" ? world.prs : { ...world.issue, number: Number(args.at(-1)?.split("/").at(-1)) }), stderr: "" };
  },
}));
vi.mock("../../../server/git/worktree-identity.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  requireWorktreeOf: async (...of: unknown[]) => {
    world.worktreeOf.push(of);
    if (world.replaced) throw world.replaced;
  },
}));
vi.mock("../../../server/git/issue-work.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  startIssueWork: async (repo: string, issue: number, _dir: string, { spawnSeeded, occupancyOf, fetchIssue }: StartIssueWorkDeps) => {
    const { fetchIssueDetail } = await importOriginal<typeof import("../../../server/git/issue-work.js")>();
    const detail = await (fetchIssue ?? fetchIssueDetail)(repo, issue);
    world.titles.push(detail?.title ?? "none");
    if (detail === null) return { ok: false, reason: "issue-not-found" };
    world.occupancyOf = occupancyOf;
    return {
      ...{ ok: true, outcome: "created", worktree: `/wt/${issue}`, branch: `issue/${issue}` },
      ...(await spawnSeeded(`/wt/${issue}`, "", `issue/${issue}`, "")),
    };
  },
}));

// Each server below is a process's worth of modules.
vi.setConfig({ testTimeout: 60_000 });

let home: string;
let exits: Array<() => Promise<unknown>>;
const queueFile = (): string =>
  path.join(home, ".mulmoterminal", readdirSync(path.join(home, ".mulmoterminal")).find((name) => name.startsWith("issue-queue")) ?? "none");
const saved = (): Array<Record<string, unknown>> => JSON.parse(readFileSync(queueFile(), "utf8"));

type Handler = (req: unknown, res: { json: (body: { message: string }) => void }) => unknown;

/** A server that starts now on that home: the modules hold what a process does. */
interface Server {
  call: (tool: string, body: object, caller: string) => Promise<string>;
  isKept: (session: string) => boolean;
  modules: { registry: typeof import("../../../server/session/registry.js"); lone: typeof import("../../../server/session/lone-agents.js") };
  /** The sessions that are still to get a cell. */
  unplaced: () => unknown[];
  /** Those an open grid was told of. */
  announced: string[];
  loops: Map<string, ReviewLoop>;
  exit: () => Promise<unknown>;
  /** It has its address now. */
  listen: () => void;
}

const endedIf = (ended: boolean): { ended: boolean; wasKilled: boolean } => ({ ended, wasKilled: ended });

async function server({
  isUserHere = true,
  isListening = true,
  close = (): boolean => true,
  dropWorkspace = async (): Promise<void> => undefined,
}: { isUserHere?: boolean; isListening?: boolean; close?: (session: string) => boolean; dropWorkspace?: () => Promise<void> } = {}): Promise<Server> {
  vi.resetModules();
  const { publishUnplacedOn } = await import("../../../server/session/unplaced-announce.js");
  const announced: string[] = [];
  publishUnplacedOn((_channel, { sessionId }) => announced.push(sessionId));
  // What a test before this one left behind reaches nothing of this one's.
  const { spawned, savedAtSpawn, held, typed } = world;
  typed.splice(0);
  const loops = new Map<string, ReviewLoop>();
  const { mountIssueSessions } = await import("../../../server/routes/issue-sessions-on-host.js");
  const { noteUserSession } = await import("../../../server/session/user-sessions.js");
  const { isKeptForWork } = await import("../../../server/session/kept-for-work.js");
  const registry = await import("../../../server/session/registry.js");
  const lone = await import("../../../server/session/lone-agents.js");
  const { drainPersistQueues } = await import("../../../server/session/reaping/persist-drain.js");
  const handlers = new Map<string, Handler>();
  const app = { post: (route: string, handler: Handler) => handlers.set(route, handler) } as unknown as Express;
  const { start: startSavedWork } = mountIssueSessions(app, {
    spawnIssueSession: async (...args) => {
      spawned.push(args);
      savedAtSpawn.push(saved()[0]);
      const sessionId = args[5]?.sessionId ?? "";
      held?.push(sessionId);
      return { sessionId, agent: args[0], seedRuns: true };
    },
    ask: {
      ...{
        permissionPending: async () => false,
        openQuestion: async () => null,
        textLeft: () => false,
        send: async (...line: unknown[]) => void typed.push(line),
      },
      ...{ sleep: async () => undefined, runsUnopened: () => false, holdMark: () => "" },
    },
    review: {
      loops,
      close: (session) => endedIf(close(session)),
      closeIfOurs: async (_session, close) => close(),
      closeIfAlone: async (_session, close) => close(),
      dropWorkspace,
    },
    cloneOf: async () => world.clone,
    reviewSettingsIn: () => world.reviewSettings as never,
    areReviewsSettling: () => world.settling,
  });
  if (isListening) startSavedWork();
  if (isUserHere) noteUserSession(USER);
  const call = async (tool: string, body: object, caller: string): Promise<string> => {
    let message = "";
    const req = { body, get: (name: string) => (name.toLowerCase() === SESSION_HEADER ? caller : undefined) };
    await handlers.get(`/api/plugin/${tool}`)?.(req, { json: (answer) => (message = answer.message) });
    return message;
  };
  exits.push(drainPersistQueues);
  return {
    call,
    isKept: isKeptForWork,
    unplaced: registry.unplacedSessionRows,
    announced,
    modules: { registry, lone },
    loops,
    exit: drainPersistQueues,
    listen: startSavedWork,
  };
}

beforeEach(() => {
  // The timers of a server that is left go with them, and none of its passes runs by itself.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  exits = [];
  home = mkdtempSync(path.join(os.tmpdir(), "mt-queue-host-"));
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  vi.stubEnv("MULMOTERMINAL_HOST", "127.0.0.1");
  [world.held, world.prs, world.spawned, world.savedAtSpawn, world.shells, world.worktreeOf, world.dirs] = [[], [], [], [], [], [], new Map()];
  [world.replaced, world.settling] = [null, false];
  [world.reviewSettings, world.clone] = [{}, "/clone"];
  [world.prAsks, world.factsAsks, world.canView, world.titles] = [0, 0, true, []];
  world.issue = { title: "Fix it", state: "open", author_association: "OWNER", created_at: "2026-12-01T00:00:00Z" };
});
afterEach(async () => {
  await Promise.all(exits.map((exit) => exit()));
  vi.useRealTimers();
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

const ISSUE = { repo: "o/r", issue: 7 };
// The machine can be slow, so this waits longer than the default.
const soon = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 10_000 });

it("starts and closes nothing while the reviews of the server before are being taken up", async () => {
  world.settling = true;
  const { call } = await server();
  await call("manageIssueQueue", { ...ISSUE, action: "add" }, USER);
  expect(await call("closeIssueSession", { session: STRANGER, force: true }, USER)).toMatch(/cannot tell yet/);
  expect(world.spawned).toEqual([]);
});

it("starts what the user queued on the agent they chose, writes down its session first, and follows it over a restart", async () => {
  const first = await server();
  expect(await first.call("manageIssueQueue", { ...ISSUE, action: "add", agent: "codex" }, USER)).toContain("is in the queue");
  await soon(() => expect(saved()[0]?.state).toBe("running"));
  const [agent, cwd, seed, run, account, options] = world.spawned[0] ?? [];
  expect([agent, cwd, run, account]).toEqual(["codex", "/wt/7", true, null]);
  expect(seed).toContain("https://github.com/o/r/issues/7");
  expect(seed).toContain("The issue queue started you");
  const session = (options as { sessionId: string }).sessionId;
  expect(world.savedAtSpawn[0]).toMatchObject({ state: "starting", run: { session, worktree: "/wt/7", branch: "issue/7" } });
  expect(first.announced).toEqual([session]);
  expect(saved()[0]).toMatchObject({ agent: "codex", run: { session, worktree: "/wt/7", branch: "issue/7", parent: null } });

  await first.modules.lone.noteLoneAgent(session, "/wt/7");
  await first.exit();
  const second = await server({ isUserHere: false });
  // Before anything else: a cell of the one that ended there before may connect at once.
  expect(second.modules.lone.loneAgentsIn("/wt/7", STRANGER)).toEqual([session]);
  expect([second.isKept(session), second.isKept(STRANGER)]).toEqual([true, false]);
  expect(await second.call("manageIssueQueue", { ...ISSUE, action: "drop" }, USER)).toContain("being worked on");
  expect(await second.call("startIssueSession", ISSUE, USER)).toContain(`already being worked on by session ${session}`);
  await soon(() => expect(second.unplaced()).toEqual([{ id: session, agent: "codex", reveal: false }]));
  expect(second.announced).toEqual([session]);
  expect(world.spawned).toHaveLength(1);
});

it("has a page wait for the implementer of the server before, until it is known what became of it", async () => {
  const first = await server();
  const session = await startedOne(first);
  await first.exit();
  world.settling = true;
  await server();
  const { isComingBack } = await import("../../../server/session/coming-back.js");
  expect([await isComingBack(session), await isComingBack(STRANGER)]).toEqual([true, false]);
});

it("takes no issue of a repository that has no clone here, or declares no reviewer", async () => {
  const { call } = await server();
  world.clone = null;
  expect(await call("manageIssueQueue", { ...ISSUE, action: "add" }, USER)).toContain("has no clone configured here");
  [world.clone, world.reviewSettings] = ["/clone", "o/r declares no reviewer"];
  expect(await call("manageIssueQueue", { ...ISSUE, action: "add" }, USER)).toContain("declares no reviewer");
  expect(await call("manageIssueQueue", { action: "list" }, USER)).toContain("is empty");
  expect(world.spawned).toEqual([]);
});

it("asks GitHub once what an issue of the queue is, and does ask for one that is started directly", async () => {
  world.canView = false;
  const made = await server();
  await startedOne(made);
  expect(world.spawned).toHaveLength(1);
  expect(await made.call("startIssueSession", { ...ISSUE, issue: 8 }, USER)).toContain("issue-not-found");
  expect(world.titles).toEqual(["Fix it", "none"]);
  expect(world.spawned).toHaveLength(1);
});

it("names the branch by what the issue is called when its turn comes, and asks no more than once then", async () => {
  [world.held, world.canView] = [null, false];
  const made = await server();
  await made.call("manageIssueQueue", { ...ISSUE, action: "add" }, USER);
  world.issue = { ...world.issue, title: "Fix it well" };
  [world.held, world.factsAsks] = [[], 0];
  await soon(() => {
    vi.advanceTimersByTime(5000);
    expect(world.titles).toEqual(["Fix it well"]);
  });
  expect(world.factsAsks).toBe(1);
});

it("keeps to the names of the files that servers before it left", async () => {
  const made = await server();
  await startedOne(made);
  await made.modules.lone.noteLoneAgent(STRANGER, "/wt/named");
  await made.exit();
  const names = readdirSync(path.join(home, ".mulmoterminal"));
  expect(names).toEqual(expect.arrayContaining(["issue-queue", "lone-agents", "user-sessions"].map((base) => `${base}-${PORT}.json`)));
});

it("takes nobody's word for the user's but that of a session noted as theirs", async () => {
  const { call } = await server();
  expect(await call("manageIssueQueue", { ...ISSUE, action: "add" }, STRANGER)).toContain("Only a terminal the user opened");
  world.issue = { ...world.issue, author_association: "NONE" };
  expect(await call("startIssueSession", ISSUE, STRANGER)).toContain("somebody outside");
  expect(world.spawned).toEqual([]);
});

/** The saved issue as a server that stopped at another moment would have left it. */
const leaveSaved = (over: object): void => writeFileSync(queueFile(), JSON.stringify([{ ...saved()[0], ...over }]));

/** An implementer on the issue, and its session. */
async function startedOne({ call }: Server): Promise<string> {
  await call("manageIssueQueue", { ...ISSUE, action: "add" }, USER);
  await soon(() => expect(saved()[0]?.state).toBe("running"));
  return (saved()[0]?.run as { session: string }).session;
}

it("gives a cell its directory again when only the mark for the cell was written down", async () => {
  const first = await server();
  const session = await startedOne(first);
  await first.exit();
  expect(first.modules.registry.sessionCwd(session)).toBeNull();
  const second = await server();
  await second.call("manageIssueQueue", { action: "list" }, USER);
  await soon(() => expect(second.modules.registry.sessionCwd(session)).toBe("/wt/7"));
});

it("gives a cell to one whose server stopped before that was written down", async () => {
  const first = await server();
  const session = await startedOne(first);
  await first.exit();
  leaveSaved({ state: "starting" });
  rmSync(path.join(home, ".mulmoterminal", "unplaced-sessions.json"));
  const second = await server();
  await second.call("manageIssueQueue", { ...ISSUE, action: "drop" }, USER);
  await soon(() => expect(second.unplaced()).toEqual([{ id: session, agent: "claude", reveal: false }]));
  expect(second.announced).toEqual([session]);
});

it.each<[string, object, boolean]>([
  ["was being started", { state: "starting" }, true],
  ["was at work", {}, true],
  ["had ended, and is the user's", { state: "held", held: "session-ended" }, false],
  ["is done", { state: "done" }, false],
])("keeps the session of one that %s, before tmux has said what runs", async (_what, over, isKept) => {
  const first = await server();
  const session = await startedOne(first);
  await first.exit();
  leaveSaved(over);
  world.held = null;
  const second = await server();
  expect([second.isKept(session), second.isKept(STRANGER)]).toEqual([isKept, false]);
});

it("knows of one that the server before it started while this one was not listening yet", async () => {
  const first = await server();
  const second = await server({ isListening: false });
  await first.modules.lone.noteLoneAgent("late", "/wt/7");
  expect(second.modules.lone.loneAgentsIn("/wt/7", STRANGER)).toEqual([]);
  second.listen();
  expect(second.modules.lone.loneAgentsIn("/wt/7", STRANGER)).toEqual(["late"]);
});

it("leaves the worktree to the next implementer when the one before is closed", async () => {
  const { call } = await server();
  await call("startIssueSession", ISSUE, USER);
  const { session } = saved()[0]?.run as { session: string };
  world.held?.splice(0);
  // It is seen to have ended, and its pull request was never there.
  await soon(() => {
    vi.advanceTimersByTime(5000);
    expect(saved()[0]).toMatchObject({ state: "held", held: "session-ended" });
  });
  await call("startIssueSession", ISSUE, USER);
  expect(world.spawned).toHaveLength(2);
  expect(await call("closeIssueSession", { session }, USER)).toContain("another implementer works in it now");
});

it("starts no other while one is being closed, which holds its place until that is over", async () => {
  mkdirSync(path.join(home, ".mulmoterminal"), { recursive: true });
  writeFileSync(path.join(home, ".mulmoterminal", "config.json"), JSON.stringify({ maxIssueSessions: 1 }));
  let answer = "";
  const made: Server = await server({
    close: (session) => {
      world.held = world.held?.filter((id) => id !== session) ?? null;
      return true;
    },
    dropWorkspace: async () => {
      answer = await made.call("startIssueSession", { repo: "o/r", issue: 8 }, USER);
    },
  });
  await made.call("startIssueSession", ISSUE, USER);
  const { session } = saved()[0]?.run as { session: string };
  made.loops.set("o/r#3", { ...loopOf(session), workspace: "/wt/review" });
  await made.call("closeIssueSession", { session, force: true }, USER);
  expect(answer).toContain("maxIssueSessions allows (1)");
  expect(world.spawned).toHaveLength(1);

  // The same when the server closes one by itself, after its merge.
  await made.call("startIssueSession", ISSUE, USER);
  const next = saved()[0]?.run as { session: string };
  made.loops.set("o/r#4", { ...loopOf(next.session), workspace: "/wt/review" });
  [answer, world.prs] = ["", [{ isCrossRepository: false, number: 3, state: "MERGED" }]];
  await soon(() => {
    vi.advanceTimersByTime(5000);
    expect(answer).toContain("maxIssueSessions allows (1)");
  });
});

const loopOf = (author: string): ReviewLoop => ({
  ...{ repo: "o/r", pr: 3, author, reviewer: STRANGER, workspace: null, rounds: [], running: false, launches: 1 },
});

it("keeps the reviewer of an implementer that has no terminal here", async () => {
  const made = await server();
  made.loops.set("o/r#3", { ...loopOf(await startedOne(made)), workspace: "/wt/review" });
  world.held?.push(STRANGER);
  await soon(() => {
    vi.advanceTimersByTime(5000);
    expect(made.isKept(STRANGER)).toBe(true);
  });
});

it("starts nobody where an agent works that no list of conversations shows, and says who", async () => {
  world.dirs.set(STRANGER, ["/wt/7"]);
  const made = await server();
  expect(await made.call("startIssueSession", ISSUE, USER)).toContain(`session ${STRANGER} already works in /wt/7`);
  expect(world.spawned).toEqual([]);
  world.dirs.clear();
  await made.call("startIssueSession", ISSUE, USER);
  expect(world.spawned).toHaveLength(1);
});

it("starts nothing that waited once its reviewer is no longer declared, and says so", async () => {
  world.held = null;
  const made = await server();
  await made.call("manageIssueQueue", { ...ISSUE, action: "add" }, USER);
  world.reviewSettings = "o/r declares no reviewer";
  world.held = [];
  await soon(() => {
    vi.advanceTimersByTime(5000);
    expect(JSON.stringify(saved()[0])).toContain("declares no reviewer");
  });
  expect(world.spawned).toEqual([]);
});

it("starts nobody in what is not the worktree of that clone any more", async () => {
  world.replaced = new Error("/wt/7 is not a worktree of /clone");
  const made = await server();
  expect(await made.call("startIssueSession", ISSUE, USER)).toContain("is not a worktree of");
  expect(world.spawned).toEqual([]);
  world.replaced = null;
  await made.call("startIssueSession", ISSUE, USER);
  expect(world.spawned).toHaveLength(1);
  expect(world.worktreeOf.at(-1)).toEqual([{ clone: "/clone", repo: "o/r", branch: "issue/7" }, "/wt/7"]);
});

it("does not take a shell that is left for the implementer of the server before", async () => {
  const session = await startedOne(await server());
  world.shells = [session];
  await server();
  await soon(() => {
    vi.advanceTimersByTime(5000);
    expect(saved()[0]).toMatchObject({ state: "held", held: "session-ended" });
  });
});

it("takes no worktree for free while tmux does not say who runs", async () => {
  await startedOne(await server());
  world.held = null;
  await expect(world.occupancyOf?.("/wt/7")).rejects.toThrow("tmux did not say");
});

it("goes by a pull request made after its implementer was started, not by an old one of the same branch", async () => {
  const made = await server();
  await startedOne(made);
  world.prs = [{ isCrossRepository: false, number: 2, state: "MERGED", mergedAt: "2001-01-01T00:00:00Z", closedAt: "2001-01-01T00:00:00Z" }];
  const asks = world.prAsks;
  await soon(() => {
    vi.advanceTimersByTime(5000);
    expect(world.prAsks).toBeGreaterThan(asks + 1);
  });
  expect(saved()[0]).toMatchObject({ state: "running" });
});

it("reads the saved issues but writes nothing before the server has its address, which another may have", async () => {
  const first = await server();
  const session = await startedOne(first);
  await first.exit();
  leaveSaved({ state: "starting" });
  world.held?.splice(0);
  const before = readFileSync(queueFile(), "utf8");
  const second = await server({ isListening: false });
  await vi.advanceTimersByTimeAsync(120_000);
  expect(second.isKept(session)).toBe(true);
  expect(readFileSync(queueFile(), "utf8")).toBe(before);
  await second.exit();
  await server();
  await soon(() => {
    vi.advanceTimersByTime(5000);
    expect(world.spawned.at(-1)?.[5]).toMatchObject({ sessionId: session, goesOn: true });
  });
});

/** The server and what it ran went down together. */
async function interrupted(): Promise<string> {
  const first = await server();
  const session = await startedOne(first);
  await first.exit();
  world.held?.splice(0);
  world.spawned.splice(0);
  return session;
}
const passed = (check: () => void): Promise<void> =>
  soon(() => {
    vi.advanceTimersByTime(5000);
    check();
  });

it("starts the session of one that was interrupted again, where it was, and tells it to go on", async () => {
  const session = await interrupted();
  await server();
  await passed(() => expect(saved()[0]).toMatchObject({ state: "running", run: { session, isAssigned: false, timesGoneOn: 1 } }));
  const [agent, cwd, seed, run, , options] = world.spawned[0] ?? [];
  expect([agent, cwd, run, world.spawned.length]).toEqual(["claude", "/wt/7", true, 1]);
  expect(seed).toContain("was interrupted");
  expect(options).toMatchObject({ sessionId: session, goesOn: true, alone: true, allTools: true, neverAsk: true, networkAccess: true });
  expect(world.worktreeOf.at(-1)).toEqual([{ clone: "/clone", repo: "o/r", branch: "issue/7" }, "/wt/7"]);
});

it("ends the reviews that the last agent of the session had asked for before it starts the next", async () => {
  const session = await interrupted();
  const dropped = vi.fn(async () => expect(world.spawned).toEqual([]));
  const made = await server({ dropWorkspace: dropped });
  made.loops.set("o/r#3", { ...loopOf(session), workspace: "/wt/review" });
  made.loops.set("o/r#4", { ...loopOf(USER), pr: 4 });
  await passed(() => expect(world.spawned).toHaveLength(1));
  expect(dropped).toHaveBeenCalledTimes(1);
  expect([...made.loops.keys()]).toEqual(["o/r#4"]);
});

it("leaves the session to the user when they have opened it again first, and types nothing into it", async () => {
  const session = await interrupted();
  leaveSaved({ state: "queued" });
  world.held?.push(session);
  await server();
  await passed(() => expect(saved()[0]).toMatchObject({ held: "session-ended", detail: expect.stringContaining("opened again") }));
  expect([world.typed, world.spawned]).toEqual([[], []]);
});

it("starts no agent in the terminal of its session while a shell is left there", async () => {
  const session = await interrupted();
  world.held?.push(session);
  world.shells = [session];
  await server();
  await passed(() =>
    expect(saved()[0]).toMatchObject({ held: "session-ended", detail: expect.stringMatching(/a shell in its cell[^]*close that cell first/) }),
  );
  expect(world.spawned).toEqual([]);
});

it("does not go on beside another agent in that worktree, nor in one that stands there instead", async () => {
  await interrupted();
  world.held?.push(STRANGER);
  world.dirs = new Map([[STRANGER, ["/wt/7"]]]);
  await server();
  await passed(() => expect(saved()[0]?.detail).toContain("already works in /wt/7"));
  world.dirs = new Map();
  world.held?.splice(0);
  world.replaced = new Error("/wt/7 is not on issue/7");
  await passed(() => expect(saved()[0]?.detail).toContain("is not on issue/7"));
  expect(world.spawned).toEqual([]);
});

it("starts what waits by itself as soon as a place is free, one pass after another", async () => {
  const first = await server();
  const session = await startedOne(first);
  await first.exit();
  const at = { ...saved()[0] };
  const waiting = { ...at, state: "queued", beganAtMs: null, run: null };
  writeFileSync(queueFile(), JSON.stringify([at, { ...waiting, issue: 8 }]));
  writeFileSync(path.join(home, ".mulmoterminal", "config.json"), JSON.stringify({ maxIssueSessions: 1 }));
  world.spawned.splice(0);
  await server();
  await vi.advanceTimersByTimeAsync(40_000);
  expect(world.spawned).toEqual([]);
  world.held?.splice(world.held.indexOf(session), 1);
  await soon(() => {
    vi.advanceTimersByTime(5000);
    expect(world.spawned.map(([, cwd]) => cwd)).toEqual(["/wt/8"]);
  });
});

it("gives its place back when only a shell is left in the terminal that was opened after a restart", async () => {
  const first = await server();
  const session = await startedOne(first);
  await first.exit();
  world.held?.splice(0);
  const { call, modules } = await server();
  const terminal = { recordsExit: true, reattached: true, agent: "claude", cwd: "/wt/7" };
  modules.registry.ptys.set(session, terminal as never);
  await soon(() => {
    vi.advanceTimersByTime(5000);
    expect(saved()[0]).toMatchObject({ state: "held", held: "session-ended" });
  });
  expect(await call("manageIssueQueue", { ...ISSUE, action: "list" }, USER)).toContain("session ended before");
});

it("says in the list which reviewer could not be closed", async () => {
  const made = await server({ close: (session) => session !== STRANGER });
  const session = await startedOne(made);
  made.loops.set("o/r#3", loopOf(session));
  world.prs = [{ isCrossRepository: false, number: 3, state: "MERGED" }];
  world.held?.splice(0);
  await soon(() => {
    vi.advanceTimersByTime(5000);
    expect(saved()[0]).toMatchObject({ state: "done", detail: expect.stringContaining(`Could not close reviewer sessions ${STRANGER}`) });
  });
});

it.each(["null", "[{ torn", '[{ "some": "other" }]'])("starts nothing on a queue that holds %j, names the file, and keeps every session", async (text) => {
  const { call } = await server();
  await call("manageIssueQueue", { ...ISSUE, action: "add" }, USER);
  await soon(() => expect(saved()[0]?.state).toBe("running"));
  const file = queueFile();
  writeFileSync(file, text);
  const after = await server();
  expect(await after.call("startIssueSession", { repo: "o/r", issue: 8 }, USER)).toContain(file);
  expect(await after.call("manageIssueQueue", { action: "list" }, USER)).toContain(file);
  expect(after.isKept(STRANGER)).toBe(true);
  expect(readFileSync(file, "utf8")).toBe(text);
  expect(world.spawned).toHaveLength(1);
});

it("says in the list what is left of an implementer whose pull request was merged", async () => {
  const { call } = await server();
  await call("manageIssueQueue", { ...ISSUE, action: "add" }, USER);
  await soon(() => expect(saved()[0]?.state).toBe("running"));
  // Looked at again and again while it has no terminal here, and no pull request yet.
  await soon(() => {
    vi.advanceTimersByTime(5000);
    expect(world.prAsks).toBeGreaterThan(3);
  });
  expect(saved()[0]?.state).toBe("running");
  world.prs = [{ isCrossRepository: false, number: 3, state: "MERGED" }];
  // tmux goes on holding its session, though it was closed.
  await soon(() => {
    vi.advanceTimersByTime(5000);
    expect(saved()[0]).toMatchObject({ state: "done", detail: expect.stringContaining("Could not close implementer session") });
  });
  expect(await call("manageIssueQueue", { action: "list" }, USER)).toContain("o/r#7 done: Could not close");
  expect(await call("manageIssueQueue", { action: "list" }, USER)).not.toContain("closeIssueSession");
});

it("goes down only once the user's session is noted", async () => {
  const { exit } = await server();
  await exit();
  expect(readdirSync(path.join(home, ".mulmoterminal")).filter((name) => name.startsWith("user-sessions"))).toHaveLength(1);
});
