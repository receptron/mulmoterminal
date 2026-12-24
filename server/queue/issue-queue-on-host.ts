// The issue queue on this server's own disk, terminals and GitHub (#4308).
import { BIND_HOST, MULMOTERMINAL_HOME, PORT } from "../config/env.js";
import { peekSaved, perServerFile, savedJsonFile } from "../infra/fs/saved-map.js";
import { tmuxHeldIfInstalled } from "../infra/process/tmux.js";
import { fetchIssueFacts } from "../git/issue-facts.js";
import { fetchBranchPr } from "../git/pr-of-branch.js";
import type { IssueStarter } from "../routes/issue-session-routes.js";
import type { IssueSession } from "../routes/issueSessions.js";
import { trackPersistQueue } from "../session/reaping/persist-drain.js";
import { ptys } from "../session/registry.js";
import { messageOf } from "../errors.js";
import { keepForWork } from "../session/kept-for-work.js";
import { spawnedSessions } from "../session/spawned-sessions.js";
import { startedSessions } from "../session/started-sessions.js";
import { createIssueQueue, type IssueQueueOnHost } from "./issue-queue.js";
import { restoredQueue } from "./queue-rules.js";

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

/** The implementers of the server before this one, which the sweep of idle sessions at boot must find before the queue has
 *  taken them up. Every session, when the file cannot be read. */
function savedImplementers(file: string): (session: string) => boolean {
  let saved: ReadonlySet<string> | "unreadable" | null = null;
  const read = (): ReadonlySet<string> | "unreadable" => {
    try {
      const running = [...restoredQueue(peekSaved(file)).values()].filter(({ state }) => state === "running");
      return new Set(running.flatMap(({ run }) => (run ? [run.session] : [])));
    } catch {
      return "unreadable";
    }
  };
  return (session) => {
    saved ??= read();
    return saved === "unreadable" || saved.has(session);
  };
}

export function issueQueueOnHost(host: QueueHost): IssueQueueOnHost {
  const file = perServerFile(MULMOTERMINAL_HOME, "issue-queue", BIND_HOST, PORT);
  const queue = createIssueQueue({
    ...host,
    file: savedJsonFile(file, "[issue-queue] the saved issues"),
    factsOf: fetchIssueFacts,
    prOf: fetchBranchPr,
    lookAtSessions,
    isRunning: isAtWorkOnHost,
    isStartedByAnother: startedSessions.has,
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
