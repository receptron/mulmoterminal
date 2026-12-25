// The route behind startIssueSession (#3413): a session hands an issue to an implementer of its own,
// in the issue's worktree, carrying the review tools. Host tool, before the plugin catch-all.
//
// The worktree comes from startIssueWork — the board's start button — so the branch, the reuse of an
// issue's existing worktree and the one-session-per-worktree check are that function's, not a copy.
// The caller is the broker's header, an assertion rather than a credential (session-ask-routes.ts).
import type { Express } from "express";
import { SESSION_HEADER, sessionIdFromHeader } from "../backends/files/presentPathRoot.js";
import type { SpawnedSession, SpawnSeeded, StartIssueWorkResult } from "../git/issue-work.js";
import type { SpawnIssueSession } from "../session/spawn/issue-session-spawn.js";
import type { FullGuiMcpAgent } from "../../common/guiMcpAgents.js";
import { issueKey, type EarlierWork, type QueuedIssue } from "../../common/issueQueue.js";
import { askedDuring, type StartClaim, type StartedBy, type StartRecords } from "../queue/start-claims.js";
import { messageOf } from "../errors.js";
import {
  implementerSeed,
  limitRefusal,
  parseStartRequest,
  runningCount,
  runningFor,
  startedMessage,
  type IssueSession,
  type StartRequest,
} from "./issueSessions.js";

type StartedWork = StartIssueWorkResult & Partial<SpawnedSession>;

export interface KnownOfWork {
  title: string | null;
  /** The user let it start: a conversation that ended in its worktree does not stand in the way. */
  isLetGo: boolean;
  /** What the last implementer left. */
  earlier: EarlierWork | null;
}

export interface IssueSessionRouteDeps {
  sessions: Map<string, IssueSession>;
  isRunning: (session: string) => boolean;
  /** Whether the repository is on GitHub: the skill the implementer runs reads issues and PRs with gh. */
  isGitHub: (repo: string) => boolean;
  /** The issues, by key, whose implementer is being closed: it holds its place until that is over, since it may fail. */
  leaving: ReadonlyMap<symbol, string>;
  /** maxIssueSessions, read at each start. */
  limit: () => number;
  /** The repository's default clone here, or null when none is configured. */
  cloneOf: (repo: string) => Promise<string | null>;
  /** startIssueWork, with the spawn it seeds the worktree through. `title` when GitHub has just said it: asking again could only fail. */
  startWork: (repo: string, issue: number, dir: string, spawnSeeded: SpawnSeeded, known: KnownOfWork) => Promise<StartedWork>;
  /** Why an implementer working in this clone would stop at its review, or null. */
  reviewRefusal: (repo: string, dir: string) => string | null;
  newSessionId: () => string;
  /** Start the agent as `session` in the worktree, running `seed`, with every GUI tool. */
  spawn: (agent: FullGuiMcpAgent, cwd: string, seed: string, session: string, onSeedSent: () => void) => Promise<SpawnedSession>;
  /** The parent may now sendToSession to the implementer. */
  recordSpawn: (child: string, parent: string) => void;
  /** Give the implementer a cell, as a visible spawnBackgroundChat session gets one. */
  /** `isAsked` when somebody waits for it: the queue starts one while the user may be at something else. */
  markVisible: (session: string, agent: FullGuiMcpAgent, isAsked: boolean) => void;
  /** Each start is saved, so that it is followed after a restart of the server too. */
  records: StartRecords;
  now: () => number;
}

/** The implementer's spawn: the issue spawner, running its seed at once, on the default login, with
 *  every GUI tool — the review loop's tools reach no other way — and, for codex, a sandbox that
 *  reaches the network and the worktree's git metadata, since it reads the issue, commits, pushes
 *  and opens the PR, and that never stops on an approval prompt nobody is there to answer. */
export const implementerSpawn =
  (spawnIssueSession: SpawnIssueSession, gitRootsOf: (cwd: string) => Promise<string[]>): IssueSessionRouteDeps["spawn"] =>
  async (agent, cwd, seed, sessionId, onSeedSent) =>
    spawnIssueSession(agent, cwd, seed, true, null, {
      sessionId,
      onSeedSent,
      allTools: true,
      networkAccess: true,
      neverAsk: true,
      alone: true,
      writableRoots: await gitRootsOf(cwd),
    });

function workFailure(deps: IssueSessionRouteDeps, request: StartRequest, work: StartedWork): string {
  // A second start for the same issue, queued behind the first in startIssueWork, finds the first's session there.
  if (work.ok && work.outcome === "resumed" && work.sessionId !== undefined && deps.sessions.get(work.sessionId)?.finished === null)
    return `${request.repo}#${request.issue} is already being worked on by session ${work.sessionId}.`;
  if (work.ok && work.outcome === "resumed")
    return `${request.repo}#${request.issue}'s worktree ${work.worktree ?? ""} already has session ${work.sessionId ?? ""}, so no new one is started. Ask the user to open that conversation again and to go on there; if only a shell is left in it, to close that first.`;
  const detail = work.detail ? ` (${work.detail})` : "";
  return `Could not start ${request.repo}#${request.issue}: ${work.reason ?? "failed"}${detail}.`;
}

/** The implementer and its issue's title. */
interface Implementer {
  entry: IssueSession;
  title: string | null;
}

interface ClaimedStart extends KnownOfWork {
  request: StartRequest;
  parent: string | null;
  claim: StartClaim;
}

/** The implementer, recorded, or why there is none. */
async function startImplementer(
  deps: IssueSessionRouteDeps,
  { request, parent, claim, title, isLetGo, earlier }: ClaimedStart,
  dir: string,
): Promise<Implementer | string> {
  const spawned = { atMs: deps.now(), branch: "" };
  const spawnSeeded: SpawnSeeded = async (cwd, _seed, branch, isReused) => {
    if (branch === null) throw new Error(`${cwd} is on no branch`);
    // Taken as the agent is spawned, after the worktree was found or cut: an earlier attempt's PR that
    // closes while that runs is still an earlier attempt's.
    Object.assign(spawned, { atMs: deps.now(), branch });
    const session = deps.newSessionId();
    await claim.starting({ session, parent, worktree: cwd, branch, startedAtMs: spawned.atMs, isAssigned: false });
    const noteSent = (): void => {
      claim.assigned(session).catch((err: unknown) => console.error(`[startIssueSession] could not note the first prompt of ${session}: ${messageOf(err)}`));
    };
    const leftOn = earlier !== null && earlier.worktree !== cwd ? earlier.branch : null;
    return deps.spawn(request.agent, cwd, implementerSeed(request, parent, { isReused, leftOn }), session, noteSent);
  };
  const work = await deps.startWork(request.repo, request.issue, dir, spawnSeeded, { title, isLetGo, earlier });
  if (!work.ok || work.outcome === "resumed" || work.sessionId === undefined || work.worktree === undefined) return workFailure(deps, request, work);
  const entry: IssueSession = {
    session: work.sessionId,
    parent,
    ...request,
    worktree: work.worktree,
    branch: spawned.branch,
    startedAtMs: spawned.atMs,
    finished: null,
    blockedTold: false,
    prUnreadable: 0,
  };
  deps.sessions.set(entry.session, entry);
  if (parent !== null) deps.recordSpawn(entry.session, parent);
  deps.markVisible(entry.session, request.agent, parent !== null);
  return { entry, title: work.issue?.title || null };
}

/** What the queue knows of the issue whose turn has come. */
export interface QueuedStart {
  seen: QueuedIssue;
  /** As GitHub has just said it. */
  title: string;
}

/** Starts implementers up to the limit, for startIssueSession and for the issue queue alike. */
export interface IssueStarter {
  running: () => number;
  hasPlace: () => boolean;
  isStarting: (issue: { repo: string; issue: number }) => boolean;
  /** The implementer at work on this issue. */
  atWorkOn: (issue: { repo: string; issue: number }) => IssueSession | undefined;
  /** The implementer, or why there is none. `parent` is the session told about it. The queue starts one with none, and
   *  only while its issue is as it was seen. */
  start: (request: StartRequest, parent: string | null, queued?: QueuedStart) => Promise<IssueSession | string>;
}

const knownOf = (queued: QueuedStart | undefined): KnownOfWork => ({
  title: queued?.title ?? null,
  isLetGo: queued?.seen.isApproved === true,
  earlier: queued?.seen.earlier ?? null,
});

export function createIssueStarter(deps: IssueSessionRouteDeps): IssueStarter {
  // Claimed before the first await and released when the start settles, so two calls that arrive
  // together cannot both pass the limit, or both take one issue, while the worktree is cut.
  const starting = new Set<string>();
  const running = (): number => runningCount(deps.sessions.values(), new Set([...starting, ...deps.leaving.values()]));
  const attempt = async (start: ClaimedStart): Promise<Implementer | string> => {
    const { request } = start;
    try {
      const dir = await deps.cloneOf(request.repo);
      if (dir === null) return `${request.repo} has no clone configured here, so there is nowhere to cut its worktree.`;
      // Nobody watches one the queue starts, so it must not come to a review it cannot have.
      const refusal = start.title !== null ? deps.reviewRefusal(request.repo, dir) : null;
      return refusal ?? (await startImplementer(deps, start, dir));
    } catch (err) {
      return `Could not start ${request.repo}#${request.issue}: ${messageOf(err)}`;
    }
  };
  const atWorkOn: IssueStarter["atWorkOn"] = (issue) => runningFor(deps.sessions.values(), issue, deps.isRunning);
  const readyFor = async (parent: string | null): Promise<{ work: QueuedIssue | undefined } | string> => {
    const { refusal, work } = parent === null ? { refusal: await deps.records.notReady(), work: undefined } : await askedDuring(deps.records, parent);
    return refusal ?? { work };
  };
  const saveAndAttempt = async (request: StartRequest, by: StartedBy, known: KnownOfWork): Promise<IssueSession | string> => {
    const claim = await deps.records.claim(request, by);
    if (typeof claim === "string") return claim;
    const made = await attempt({ request, parent: by.parent, claim, ...known });
    if (typeof made === "string") {
      await claim.failed(made);
      return made;
    }
    await claim.started(made.entry, made.title);
    return made.entry;
  };
  return {
    running,
    hasPlace: () => running() < deps.limit(),
    atWorkOn,
    isStarting: (issue) => starting.has(issueKey(issue)),
    async start(request, parent, queued) {
      const name = `${request.repo}#${request.issue}`;
      const ready = await readyFor(parent).catch((err: unknown) => `${name} was not started: the saved issues could not be read: ${messageOf(err)}`);
      if (typeof ready === "string") return ready;
      const already = atWorkOn(request);
      if (already) return `${name} is already being worked on by session ${already.session}.`;
      const refusal = limitRefusal(running(), deps.limit());
      if (refusal !== null) return refusal;
      const key = issueKey(request);
      if (starting.has(key)) return `${name} is being started already.`;
      starting.add(key);
      return saveAndAttempt(request, { parent, work: ready.work, ...(queued && { seen: queued.seen }) }, knownOf(queued))
        .catch((err: unknown) => `${name} was not started: ${messageOf(err)}`)
        .finally(() => {
          starting.delete(key);
        });
    },
  };
}

export function mountIssueSessionRoutes(app: Express, deps: IssueSessionRouteDeps): IssueStarter {
  const starter = createIssueStarter(deps);
  app.post("/api/plugin/startIssueSession", async (req, res) => {
    const request = parseStartRequest(req.body);
    if (!request.ok) return res.json({ message: `startIssueSession: ${request.error}` });
    const parent = sessionIdFromHeader(req.get(SESSION_HEADER));
    if (!parent) return res.json({ message: "startIssueSession works only from a MulmoTerminal terminal." });
    if (!deps.isGitHub(request.repo))
      return res.json({ message: `${request.repo} is not a GitHub repository; the implementer's skill reads issues and pull requests with gh.` });
    const entry = await starter.start(request, parent);
    if (typeof entry === "string") return res.json({ message: entry });
    return res.json({ message: startedMessage(entry, starter.running(), deps.limit()), jsonData: { chatId: entry.session } });
  });
  return starter;
}
