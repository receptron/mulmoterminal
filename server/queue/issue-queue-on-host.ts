// The issue queue on this server's own disk, terminals and GitHub (#4308).
import type { IssueRun, QueuedIssue } from "../../common/issueQueue.js";
import type { TerminalAgent } from "../../common/sessionAgent.js";
import { BIND_HOST, MULMOTERMINAL_HOME, PORT } from "../config/env.js";
import { perServerFile, readWhole, strictJsonFile } from "../infra/fs/saved-map.js";
import { fetchIssueFacts } from "../git/issue-facts.js";
import { fetchBranchPr } from "../git/pr-of-branch.js";
import type { IssueStarter } from "../routes/issue-session-routes.js";
import type { IssueSession } from "../routes/issueSessions.js";
import { trackPersistQueue } from "../session/reaping/persist-drain.js";
import { heldSessions, isAtWorkOnHost } from "../session/agents-at-work.js";
import { noteStartedAlone } from "../session/alone-in-dir.js";
import { messageOf } from "../errors.js";
import { keepForWork } from "../session/kept-for-work.js";
import { devTerminalCwdsHydrated, placedSessionsHydrated, unplacedSessionsHydrated } from "../session/registry.js";
import { showQuietly } from "../session/unplaced-announce.js";
import { spawnedSessions } from "../session/spawned-sessions.js";
import { keepUserSessions } from "../session/user-sessions.js";
import { createIssueQueue, type IssueQueueOnHost } from "./issue-queue.js";
import { isSavedQueue, restoredQueue } from "./queue-rules.js";

const PASS_INTERVAL_MS = 30_000;

export interface QueueHost {
  sessions: Map<string, IssueSession>;
  starter: () => IssueStarter;
  repoRefusal: (repo: string) => Promise<string | null>;
  closing: ReadonlyMap<string, unknown>;
}

const queueFile = (): string => perServerFile(MULMOTERMINAL_HOME, "issue-queue", BIND_HOST, PORT);

const mayRunIn = (file: string): QueuedIssue[] =>
  [...restoredQueue(readWhole(file, isSavedQueue)).values()].filter(({ state }) => state === "starting" || state === "running");

/** The implementers of the server before this one, which the sweep of idle sessions at boot must find before the queue has
 *  taken them up. Every session, when the file cannot be read. */
function savedImplementers(file: string): (session: string) => boolean {
  let known: ReadonlySet<string> | null = null;
  const read = (): ReadonlySet<string> | null => {
    try {
      return new Set(mayRunIn(file).flatMap(({ run }) => (run ? [run.session] : [])));
    } catch {
      return null;
    }
  };
  return (session) => {
    known ??= read();
    return known === null || known.has(session);
  };
}

/** Before the first cell can connect: nobody starts beside one that still runs. */
function noteSavedAlone(file: string): void {
  try {
    mayRunIn(file).forEach(({ run }) => run?.worktree && noteStartedAlone(run.session, run.worktree));
  } catch {
    // The queue notes them once it has read the file, and starts nothing before.
  }
}

/** For a server that stopped before it had written down that the session is still to get its cell. One that had one stays as it is. */
async function showAgain({ session, worktree }: IssueRun, agent: TerminalAgent): Promise<void> {
  await Promise.all([unplacedSessionsHydrated, placedSessionsHydrated, devTerminalCwdsHydrated]);
  showQuietly(session, agent, worktree);
}

export function issueQueueOnHost(host: QueueHost): IssueQueueOnHost {
  const file = queueFile();
  const queue = createIssueQueue({
    ...host,
    file: strictJsonFile(file, isSavedQueue),
    factsOf: fetchIssueFacts,
    prOf: fetchBranchPr,
    lookAtSessions: heldSessions.look,
    isRunning: isAtWorkOnHost,
    isUsers: keepUserSessions().has,
    showAgain,
    noteStartedAlone,
    noteRecorded: heldSessions.noteRecorded,
    recordSpawn: (child, parent) => spawnedSessions.recordSpawn(child, parent),
    now: () => Date.now(),
  });
  trackPersistQueue(queue.stop);
  const isSaved = savedImplementers(file);
  keepForWork("saved-issue-work", (session) => !queue.isRecovered() && isSaved(session));
  return queue;
}

/** Looks again a while after each pass ends, so a slow gh never runs two at once. */
export function startIssueQueue(queue: Pick<IssueQueueOnHost, "pass" | "notReady">): void {
  noteSavedAlone(queueFile());
  // At once, since nothing can be started before it. A pass does it again when it fails.
  queue.notReady().catch((err: unknown) => console.error(`[issue-queue] ${messageOf(err)}`));
  const pass = (): void => {
    void queue.pass().finally(() => setTimeout(pass, PASS_INTERVAL_MS).unref());
  };
  setTimeout(pass, PASS_INTERVAL_MS).unref();
}
