// The issue queue on this server's own disk, terminals and GitHub (#4308).
import type { IssueRun } from "../../common/issueQueue.js";
import type { TerminalAgent } from "../../common/sessionAgent.js";
import { BIND_HOST, MULMOTERMINAL_HOME, PORT } from "../config/env.js";
import { perServerFile, readWhole, strictJsonFile } from "../infra/fs/saved-map.js";
import { fetchIssueFacts } from "../git/issue-facts.js";
import { fetchBranchPr } from "../git/pr-of-branch.js";
import type { IssueStarter } from "../routes/issue-session-routes.js";
import type { IssueSession } from "../routes/issueSessions.js";
import { trackPersistQueue } from "../session/reaping/persist-drain.js";
import { heldSessions, isAtWorkOnHost } from "../session/agents-at-work.js";
import { setComingBack } from "../session/coming-back.js";
import { keepForWork } from "../session/kept-for-work.js";
import { devTerminalCwdsHydrated, placedSessionsHydrated, unmarkPlaced, unplacedSessionsHydrated } from "../session/registry.js";
import { showQuietly } from "../session/unplaced-announce.js";
import { spawnedSessions } from "../session/spawned-sessions.js";
import { keepLoneAgents, readLoneAgentsAgain } from "../session/lone-agents.js";
import { keepUserSessions } from "../session/user-sessions.js";
import { createIssueQueue, type IssueQueueOnHost } from "./issue-queue.js";
import type { AbsentEnds } from "./queue-pass.js";
import { isSavedQueue, restoredQueue } from "./queue-rules.js";

const PASS_INTERVAL_MS = 30_000;

export interface QueueHost {
  sessions: Map<string, IssueSession>;
  starter: () => IssueStarter;
  repoRefusal: (repo: string) => Promise<string | null>;
  closing: ReadonlyMap<string, unknown>;
  ends: () => AbsentEnds;
  /** False while it cannot be told which sessions run. */
  lookAtSessions: () => Promise<boolean>;
}

/** The implementers of the server before this one, which the sweep of idle sessions at boot must find before the queue has
 *  taken them up. Every session, when the file cannot be read. */
function savedImplementers(file: string): (session: string) => boolean {
  let known: ReadonlySet<string> | null = null;
  const read = (): ReadonlySet<string> | null => {
    try {
      const mayRun = [...restoredQueue(readWhole(file, isSavedQueue)).values()].filter(({ state }) => state === "starting" || state === "running");
      return new Set(mayRun.flatMap(({ run }) => (run ? [run.session] : [])));
    } catch {
      return null;
    }
  };
  return (session) => {
    known ??= read();
    return known === null || known.has(session);
  };
}

/** For a server that stopped before it had written down that the session is still to get its cell. One that had one stays as it is. */
async function showAgain({ session, worktree, timesGoneOn }: IssueRun, agent: TerminalAgent): Promise<void> {
  await Promise.all([unplacedSessionsHydrated, placedSessionsHydrated, devTerminalCwdsHydrated]);
  // The cell on record may be the one it had before it was interrupted. A page that shows it already gives it no other.
  if (timesGoneOn !== undefined) unmarkPlaced(session);
  showQuietly(session, agent, worktree);
}

export function issueQueueOnHost(host: QueueHost): IssueQueueOnHost {
  const file = perServerFile(MULMOTERMINAL_HOME, "issue-queue", BIND_HOST, PORT);
  keepLoneAgents();
  const queue = createIssueQueue({
    ...host,
    file: strictJsonFile(file, isSavedQueue),
    factsOf: fetchIssueFacts,
    prOf: fetchBranchPr,
    isRunning: isAtWorkOnHost,
    isUsers: keepUserSessions().has,
    showAgain,
    noteRecorded: heldSessions.noteRecorded,
    recordSpawn: (child, parent) => spawnedSessions.recordSpawn(child, parent),
    now: () => Date.now(),
  });
  trackPersistQueue(queue.stop);
  const isSaved = savedImplementers(file);
  keepForWork("saved-issue-work", (session) => !queue.isRecovered() && isSaved(session));
  setComingBack("issues", queue.mayComeBack);
  return queue;
}

/** Looks again a while after each pass ends, so a slow gh never runs two at once. */
export function startIssueQueue(queue: Pick<IssueQueueOnHost, "pass">): void {
  readLoneAgentsAgain();
  const pass = (): void => {
    void queue.pass().finally(() => setTimeout(pass, PASS_INTERVAL_MS).unref());
  };
  // At once: the cells of the interrupted sessions wait for it.
  pass();
}
