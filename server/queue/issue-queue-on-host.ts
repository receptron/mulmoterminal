// The issue queue on this server's own disk, terminals and GitHub (#4308).
import { BIND_HOST, MULMOTERMINAL_HOME, PORT } from "../config/env.js";
import { peekSaved, perServerFile, strictJsonFile } from "../infra/fs/saved-map.js";
import { fetchIssueFacts } from "../git/issue-facts.js";
import { fetchBranchPr } from "../git/pr-of-branch.js";
import type { IssueStarter } from "../routes/issue-session-routes.js";
import type { IssueSession } from "../routes/issueSessions.js";
import { trackPersistQueue } from "../session/reaping/persist-drain.js";
import { heldSessions, isAtWorkOnHost } from "../session/agents-at-work.js";
import { messageOf } from "../errors.js";
import { keepForWork } from "../session/kept-for-work.js";
import { spawnedSessions } from "../session/spawned-sessions.js";
import { keepUserSessions } from "../session/user-sessions.js";
import { createIssueQueue, type IssueQueueOnHost } from "./issue-queue.js";
import { isSavedQueue, restoredQueue } from "./queue-rules.js";

const PASS_INTERVAL_MS = 30_000;

export interface QueueHost {
  sessions: Map<string, IssueSession>;
  starter: () => IssueStarter;
  repoRefusal: (repo: string) => Promise<string | null>;
  closing: ReadonlySet<string>;
}

/** The implementers of the server before this one, which the sweep of idle sessions at boot must find before the queue has
 *  taken them up. Every session, when the file cannot be read. */
function savedImplementers(file: string): (session: string) => boolean {
  let known: ReadonlySet<string> | null = null;
  const read = (): ReadonlySet<string> | null => {
    try {
      const saved = peekSaved(file);
      if (saved !== null && !isSavedQueue(saved)) return null;
      const mayRun = [...restoredQueue(saved).values()].filter(({ state, held }) => state === "starting" || state === "running" || held === "session-ended");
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

export function issueQueueOnHost(host: QueueHost): IssueQueueOnHost {
  const file = perServerFile(MULMOTERMINAL_HOME, "issue-queue", BIND_HOST, PORT);
  const queue = createIssueQueue({
    ...host,
    file: strictJsonFile(file, isSavedQueue),
    factsOf: fetchIssueFacts,
    prOf: fetchBranchPr,
    lookAtSessions: heldSessions.look,
    isRunning: isAtWorkOnHost,
    isUsers: keepUserSessions().has,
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
  // At once, since nothing can be started before it. A pass does it again when it fails.
  queue.notReady().catch((err: unknown) => console.error(`[issue-queue] ${messageOf(err)}`));
  const pass = (): void => {
    void queue.pass().finally(() => setTimeout(pass, PASS_INTERVAL_MS).unref());
  };
  setTimeout(pass, PASS_INTERVAL_MS).unref();
}
