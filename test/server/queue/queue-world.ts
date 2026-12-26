// A server with an issue queue (#4308) whose disk, GitHub, terminals and agents the specs set.
import { afterEach, expect, vi } from "vitest";
import { issueKey, revisionOf, type QueuedIssue, type SaidOfIssue } from "../../../common/issueQueue.js";
import type { IssueFacts, NO_SUCH_ISSUE } from "../../../server/git/issue-facts.js";
import type { BranchPr } from "../../../server/git/pr-of-branch.js";
import { isSavedQueue } from "../../../server/queue/queue-rules.js";
import { createIssueQueue, type IssueQueueDeps, type IssueQueueOnHost } from "../../../server/queue/issue-queue.js";
import { closeImplementer, type CloseHow, type IssueSessionCloseDeps } from "../../../server/routes/issue-session-close.js";
import { createIssueStarter, type IssueSessionRouteDeps, type IssueStarter } from "../../../server/routes/issue-session-routes.js";
import { tellStarter, watchIssueSessions, type IssueSessionWatchDeps } from "../../../server/routes/issue-session-watch.js";
import type { IssueSession, StartRequest } from "../../../server/routes/issueSessions.js";
import type { PR_UNREADABLE } from "../../../server/routes/issueSessionWatch.js";

export const USER = "user-cell";
export const NOW = 1_790_000_000_000;
export const INSIDE: IssueFacts = {
  title: "Fix it",
  isOpen: true,
  isPullRequest: false,
  isFromInside: true,
  createdAtMs: NOW - 1000,
  movedTo: null,
  isRenumbered: false,
};
export const OTHER: IssueSession = {
  ...{ session: "other", parent: USER, repo: "o/r", issue: 99, agent: "claude", worktree: "/wt/99", branch: "issue/99" },
  ...{ startedAtMs: NOW, finished: null, blockedTold: false, prUnreadable: 0 },
};
export const ask = (issue: number, repo = "o/r"): StartRequest => ({ repo, issue, agent: "claude" });

export interface QueueWorld {
  disk: unknown;
  facts: Map<number, IssueFacts | null | typeof NO_SUCH_ISSUE>;
  /** Of one repository's issue, `owner/repo#7`, where it is not as in the others. */
  factsIn: Map<string, IssueFacts>;
  sessions: Map<string, IssueSession>;
  running: Set<string>;
  users: Set<string>;
  closing: Map<string, Promise<void>>;
  leaving: Map<symbol, string>;
  pr: BranchPr | null | typeof PR_UNREADABLE;
  /** What GitHub takes to say what an issue is. */
  factsDelay: Promise<void>;
  /** What GitHub takes to say it. */
  prDelay: Promise<void>;
  limit: number;
  canLook: boolean;
  /** What it takes to say which sessions run. */
  lookDelay: Promise<void>;
  /** The first prompt of what is started is sent. */
  sendsSeed: boolean;
  failure: string | null;
  isSavable: boolean;
  /** That an agent is about to run can be saved too. */
  isRunSavable: boolean;
  /** What it takes to cut a worktree. */
  workDelay: Promise<void>;
  now: number;
  queue: IssueQueueOnHost;
  starter: IssueStarter;
  refusal: string | null;
  /** Of the session that is started next. */
  nextId: string;
}

const usedIds = new Set<string>();
/** What the server under test stands on, and the server itself. */
export const world: QueueWorld = {} as QueueWorld;
export const spawn = vi.fn<IssueSessionRouteDeps["spawn"]>();
export const goOn = vi.fn<IssueSessionRouteDeps["goOn"]>();
export const recordSpawn = vi.fn<IssueQueueDeps["recordSpawn"]>();
export const noteRecorded = vi.fn<IssueQueueDeps["noteRecorded"]>();
export const showAgain = vi.fn<IssueQueueDeps["showAgain"]>();
export const told = vi.fn<(parent: string, text: string) => void>();
/** Whether each of these, when its starter is not free yet, needs no saying any more. */
export const noLongerSo: (() => boolean)[] = [];
export const removeWorktree = vi.fn<(worktree: string) => Promise<void>>();

export const isRunning = (session: string): boolean => world.running.has(session);
export const prOf = vi.fn<IssueQueueDeps["prOf"]>();

/** What was written that the next server would refuse to read. */
const unreadable: unknown[] = [];
afterEach(() => expect(unreadable.splice(0)).toEqual([]));

const startWork: IssueSessionRouteDeps["startWork"] = async (_repo, issue, _dir, spawnSeeded) => {
  await world.workDelay;
  if (world.failure !== null) return { ok: false, reason: "worktree-failed", detail: world.failure };
  const worktree = `/wt/${issue}`;
  world.nextId = [`s-${issue}`, `s-${issue}-again`].find((id) => !world.running.has(id) && !usedIds.has(id)) ?? "";
  return {
    ok: true,
    outcome: "created",
    worktree,
    branch: `issue/${issue}`,
    issue: { number: issue, title: `Title ${issue}`, body: "" },
    ...(await spawnSeeded(worktree, "", `issue/${issue}`, `Title ${issue}`)),
  };
};

/** The queue of a server that starts now, on what the disk holds, with the starter it has there. */
export function server(): IssueQueueOnHost {
  const made: IssueQueueOnHost = createIssueQueue({
    file: {
      read: async () => structuredClone(world.disk),
      write: async (records) => {
        const isRunNew = [...records].some(({ state, run }) => state === "starting" && run !== null);
        if (!world.isSavable || (isRunNew && !world.isRunSavable)) throw new Error("no space");
        if (!isSavedQueue(records)) unreadable.push(records);
        world.disk = structuredClone(records);
      },
    },
    sessions: world.sessions,
    starter: () => world.starter,
    factsOf: async (repo, issue) => {
      await world.factsDelay;
      return world.factsIn.get(`${repo}#${issue}`) ?? world.facts.get(issue) ?? null;
    },
    prOf,
    lookAtSessions: async () => {
      await world.lookDelay;
      return world.canLook;
    },
    isRunning,
    isUsers: async (session) => world.users.has(session),
    closing: world.closing,
    ends: () => ({
      close: (entry) => closedAs(entry, { isAbsent: true }),
      tell: (entry, event, closed) => tellStarter(watchDeps(), entry, event, closed),
    }),
    recordSpawn,
    noteRecorded,
    showAgain,
    repoRefusal: async (repo) => (repo === "o/none" ? "o/none has no clone" : null),
    now: () => world.now,
  });
  world.starter = createIssueStarter({
    sessions: world.sessions,
    isRunning,
    leaving: world.leaving,
    isGitHub: () => true,
    limit: () => world.limit,
    cloneOf: async () => "/clone",
    startWork,
    spawn,
    goOn,
    recordSpawn: () => undefined,
    reviewRefusal: () => world.refusal,
    newSessionId: () => world.nextId,
    markVisible: () => undefined,
    records: made,
    now: () => world.now,
  });
  return made;
}

async function closedAs(entry: IssueSession, how: CloseHow): Promise<string> {
  const close = (session: string): ReturnType<IssueSessionCloseDeps["close"]> => {
    world.running.delete(session);
    return { ended: true, wasKilled: true };
  };
  const deps: IssueSessionCloseDeps = {
    ...{
      sessions: world.sessions,
      loops: new Map(),
      close,
      closeIfOurs: async (_session, close) => close(),
      closeIfAlone: async (_session, close) => close(),
      dropWorkspace: async () => undefined,
    },
    ...{ closing: world.closing, leaving: world.leaving, isGone: async (session) => !isRunning(session), isEnding: () => false },
    ...{ takeStock: async () => null, isTakenOver: () => false, isWorktreeNeeded: world.queue.isWorktreeNeeded },
    ...{ lookAtSessions: async () => world.canLook, noteClosed: world.queue.noteClosed, goesOnIn: world.queue.goesOnIn },
    removeWorktree: async ({ worktree }) => {
      await removeWorktree(worktree);
      return { removed: true };
    },
  };
  return JSON.stringify(await closeImplementer(deps, entry, how));
}

const watchDeps = (): IssueSessionWatchDeps => ({
  sessions: world.sessions,
  isRunning,
  lookAtSessions: async () => world.canLook,
  prOf,
  blocked: async () => false,
  // Its starter is not free yet.
  deliver: (parent, text, isOver) => {
    noLongerSo.push(isOver);
    told(parent, text);
    return new Promise(() => undefined);
  },
  tellHeld: async () => undefined,
  noteEnded: world.queue.noteEnded,
  closeFinished: (entry) => closedAs(entry, { holdsPlace: true }),
});

/** One look of the watch over the implementers. */
export const watched = (): Promise<void> => watchIssueSessions(watchDeps());

/** Its starter closes one that ended. */
export const closedByStarter = (entry: IssueSession): Promise<string> => closedAs(entry, {});

export async function startedBy(request: StartRequest, parent: string | null): Promise<IssueSession> {
  const entry = await world.starter.start(request, parent);
  if (typeof entry === "string") throw new Error(entry);
  return entry;
}

export const saved = (): QueuedIssue[] => world.disk as QueuedIssue[];
/** The user's word on an issue as the page shows it now. */
export const onPage = (issue: number, repo = "o/r"): SaidOfIssue => {
  const item = saved().find((one) => issueKey(one) === issueKey({ repo, issue }));
  return { repo, issue, revision: item ? revisionOf(item) : "" };
};
export const stateOf = (issue: number): string | undefined => saved().find((item) => item.issue === issue)?.state;
export const heldAs = (issue: number): string | null | undefined => saved().find((item) => item.issue === issue)?.held;
export const startedIssues = (): number[] => spawn.mock.calls.map(([, cwd]) => Number(cwd.split("/").at(-1)));
export const settled = async (): Promise<void> => {
  await world.queue.pass();
  await world.queue.idle();
};
/** What a server does on its own: it takes up what ran before it, looks at each implementer, and passes over the queue. */
export const looked = async (): Promise<void> => {
  await world.queue.notReady();
  await watched();
  await settled();
};
export const restart = (): void => {
  world.sessions.clear();
  world.queue = server();
};

/** A new home, with nobody at work but the user. */
export function newWorld(): void {
  world.disk = null;
  world.facts = new Map([7, 8, 9].map((issue) => [issue, INSIDE]));
  world.factsIn = new Map();
  world.sessions = new Map();
  world.running = new Set([USER]);
  [world.users, world.closing, world.leaving] = [new Set([USER]), new Map(), new Map()];
  [world.pr, world.limit, world.canLook, world.failure, world.isSavable, world.now] = [null, 1, true, null, true, NOW];
  [world.refusal, world.nextId, world.prDelay, world.factsDelay] = [null, "", Promise.resolve(), Promise.resolve()];
  [world.lookDelay, world.workDelay, world.isRunSavable] = [Promise.resolve(), Promise.resolve(), true];
  usedIds.clear();
  spawn.mockReset().mockImplementation(async (agent, _cwd, _seed, sessionId, onSeedSent) => {
    world.running.add(sessionId);
    usedIds.add(sessionId);
    if (world.sendsSeed) onSeedSent();
    return { sessionId, agent, seedRuns: true };
  });
  goOn.mockReset().mockImplementation(async ({ run }, _seed, onSeedSent) => {
    world.running.add(run.session);
    if (world.sendsSeed) onSeedSent();
  });
  noLongerSo.length = 0;
  [recordSpawn, noteRecorded, told, removeWorktree].forEach((fn) => fn.mockReset());
  prOf.mockReset().mockImplementation(async () => {
    await world.prDelay;
    return world.pr;
  });
  showAgain.mockReset().mockResolvedValue(undefined);
  world.sendsSeed = true;
  world.queue = server();
}
