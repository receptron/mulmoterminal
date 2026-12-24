// The issue queue on this server's own disk, terminals and GitHub (#4308).
import { BIND_HOST, MULMOTERMINAL_HOME, PORT } from "../config/env.js";
import { perServerFile, savedJsonFile } from "../infra/fs/saved-map.js";
import { tmuxHeldIfInstalled } from "../infra/process/tmux.js";
import { fetchIssueFacts } from "../git/issue-facts.js";
import { fetchBranchPr } from "../git/pr-of-branch.js";
import type { IssueStarter } from "../routes/issue-session-routes.js";
import type { IssueSession } from "../routes/issueSessions.js";
import { trackPersistQueue } from "../session/reaping/persist-drain.js";
import { ptys } from "../session/registry.js";
import { spawnedSessions } from "../session/spawned-sessions.js";
import { createIssueQueue, type IssueQueueOnHost } from "./issue-queue.js";

const PASS_INTERVAL_MS = 30_000;

/** A session of a server before this one goes on in tmux, with no terminal here until somebody looks at it. */
let held: ReadonlySet<string> = new Set();

export const isAtWorkOnHost = (session: string): boolean => ptys.has(session) || held.has(session);

async function lookAtSessions(): Promise<boolean> {
  const now = await tmuxHeldIfInstalled();
  if (now === null) return false;
  held = new Set(now);
  return true;
}

export interface QueueHost {
  sessions: Map<string, IssueSession>;
  starter: () => IssueStarter;
  repoRefusal: (repo: string) => Promise<string | null>;
}

export function issueQueueOnHost(host: QueueHost): IssueQueueOnHost {
  const queue = createIssueQueue({
    ...host,
    file: savedJsonFile(perServerFile(MULMOTERMINAL_HOME, "issue-queue", BIND_HOST, PORT), "[issue-queue] the saved issues"),
    factsOf: fetchIssueFacts,
    prOf: fetchBranchPr,
    lookAtSessions,
    isRunning: isAtWorkOnHost,
    isStartedByAnother: (session) => spawnedSessions.parentOf(session) !== undefined,
    recordSpawn: (child, parent) => spawnedSessions.recordSpawn(child, parent),
    now: () => Date.now(),
  });
  trackPersistQueue(queue.idle);
  return queue;
}

/** Looks again a while after each pass ends, so a slow gh never runs two at once. */
export function startIssueQueue(queue: Pick<IssueQueueOnHost, "pass">): void {
  const pass = (): void => {
    void queue.pass().finally(() => setTimeout(pass, PASS_INTERVAL_MS).unref());
  };
  setTimeout(pass, PASS_INTERVAL_MS).unref();
}
