// The preparing of releases (#4365) on this server's own clones, sessions and GitHub.
import { hasTasksRunning } from "../session/activity/activity-transition.js";
import { randomUUID } from "node:crypto";
import type { QueuedIssue } from "../../common/issueQueue.js";
import { defaultCloneOf } from "../../common/repoDirs.js";
import { githubRepoName } from "../../common/repoEntry.js";
import { getCwdPresets, getRepoDirs } from "../config/config-routes.js";
import { loadDirConfig } from "../config/dir/dir-config.js";
import { BIND_HOST, CLAUDE_CWD, MULMOTERMINAL_HOME, PORT } from "../config/env.js";
import { messageOf } from "../errors.js";
import { repoDirsFromPresets } from "../git/repo-dirs.js";
import { perServerFile, readWhole, strictJsonFile } from "../infra/fs/saved-map.js";
import { heldSessions, isAtWorkOnHost } from "../session/agents-at-work.js";
import { setComingBack } from "../session/coming-back.js";
import { askedQuestions } from "../session/asked/asked-on-host.js";
import { onEndedForGood } from "../session/ended-for-good.js";
import { closedSessionsHydrated, isSessionClosed } from "../session/closed-sessions.js";
import { keepForWork } from "../session/kept-for-work.js";
import { activity, promptCounts } from "../session/registry.js";
import { trackPersistQueue } from "../session/reaping/persist-drain.js";
import type { SpawnIssueSession } from "../session/spawn/issue-session-spawn.js";
import { showQuietly } from "../session/unplaced-announce.js";
import { fetchReleaseFacts } from "./release-facts.js";
import { isSavedRuns, restoredRuns, type ReleaseRun } from "./release-rules.js";
import { createReleaseWatch, TASK_GIVEN_WITHIN_MS, type DeclaredRelease, type ReleaseWatchDeps } from "./release-watch.js";

const FIRST_PASS_MS = 60_000;
const PASS_INTERVAL_MS = 30 * 60_000;
const LOOK_AGAIN_MS = 1000;
const AT_WORK: readonly QueuedIssue["state"][] = ["queued", "starting", "running"];

async function declaredHere(): Promise<DeclaredRelease[]> {
  const entries = await repoDirsFromPresets(getCwdPresets(), getRepoDirs());
  return entries.flatMap((entry) => {
    const repo = githubRepoName(entry.repo);
    const dir = defaultCloneOf(entries, entry.repo);
    const settings = dir === null ? null : loadDirConfig(dir).release;
    return repo && dir !== null && settings ? [{ repo, dir, settings }] : [];
  });
}

export interface ReleasesHost {
  spawnIssueSession: SpawnIssueSession;
  issues: () => Promise<QueuedIssue[]>;
  /** Closes it when nothing but its agent is in it. Null when it was left. */
  closeIfAlone: (session: string) => Promise<boolean | null>;
}

const hasTakenPrompt = (session: string): boolean => (promptCounts.get(session) ?? 0) > 0;
/** In a turn, or with something running that a turn has left, or it cannot be told. */
const isBusy = (session: string): boolean => {
  const now = activity.get(session);
  return isAtWorkOnHost(session) && (now?.working === true || hasTasksRunning(now) || now?.presumedIdle === true);
};

const spawnOnHost =
  ({ spawnIssueSession }: ReleasesHost): ReleaseWatchDeps["spawn"] =>
  async (sessionId, turn, onAssigned) => {
    // The time is kept to only together with `onSeedSent`.
    const typeSeedUntilMs = Date.now() + TASK_GIVEN_WITHIN_MS;
    await spawnIssueSession("claude", CLAUDE_CWD, turn, true, null, { sessionId, allTools: true, typeSeedUntilMs, onSeedSent: () => undefined });
    showQuietly(sessionId, "claude", CLAUDE_CWD);
    // What is typed at a login is lost, so only the agent's own word counts.
    const look = setInterval(() => {
      const isTaken = hasTakenPrompt(sessionId);
      if (isTaken) onAssigned();
      // Also long after the task was typed: the user may sign in, and go on from there.
      if (isTaken || !isAtWorkOnHost(sessionId)) clearInterval(look);
    }, LOOK_AGAIN_MS).unref();
  };

function savedRuns(file: string): ReleaseRun[] {
  try {
    return [...restoredRuns(readWhole(file, isSavedRuns)).values()];
  } catch (err) {
    console.error(`[release] ${messageOf(err)}`);
    return [];
  }
}

/** Answers what starts it. Its sessions are kept from now on, for the sweep of idle ones comes before that. */
export function releasesOnHost(host: ReleasesHost): () => void {
  const file = perServerFile(MULMOTERMINAL_HOME, "releases", BIND_HOST, PORT);
  const before = savedRuns(file);
  before.forEach(({ session }) => heldSessions.noteRecorded(session));
  const watch = createReleaseWatch(
    {
      file: strictJsonFile(file, isSavedRuns),
      declared: declaredHere,
      factsOf: fetchReleaseFacts,
      lookAtSessions: async () => {
        await closedSessionsHydrated;
        return heldSessions.look();
      },
      isRunning: isAtWorkOnHost,
      hasTakenPrompt,
      hasOpenQuestion: async (session) => (await askedQuestions.of(session)) !== null,
      isClosed: isSessionClosed,
      isQueueBusy: async (repo) => (await host.issues()).some((item) => item.repo.toLowerCase() === repo.toLowerCase() && AT_WORK.includes(item.state)),
      newSessionId: randomUUID,
      close: async (session) => (isBusy(session) ? null : host.closeIfAlone(session)),
      spawn: spawnOnHost(host),
      now: () => Date.now(),
    },
    before,
  );
  keepForWork("release", watch.isAtRelease);
  setComingBack("release", watch.mayComeBack);
  onEndedForGood(watch.noteEnded);
  trackPersistQueue(watch.stop);
  const pass = (): void => {
    void watch.pass().finally(() => setTimeout(pass, PASS_INTERVAL_MS).unref());
  };
  return () => {
    setTimeout(pass, FIRST_PASS_MS).unref();
  };
}
