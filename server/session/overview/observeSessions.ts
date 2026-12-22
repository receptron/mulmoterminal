// What buildOverview needs to know about every session this machine is running (#4225), read from the
// registry, tmux and each directory's git remote.
import { openQuestionOf, type RecordedCall } from "../../../common/askQuestion.js";
import { sessionDisplayName } from "../../../common/sessionMemo.js";
import { repoForDir } from "../../git/forge-support.js";
import { tmuxHeldSessionIdsAsync } from "../../infra/process/tmux.js";
import { blockedOnDialog } from "../activity/activity-transition.js";
import {
  activity,
  activityStateHydrated,
  aiTitles,
  backgroundSessionsHydrated,
  devTerminalCwdsHydrated,
  isBackgroundSession,
  knownSessions,
  lastHookEvent,
  lastPrompts,
  openQuestions,
  ptys,
  sessionMemos,
  sessionMemosHydrated,
  translationWorkerIds,
} from "../registry.js";
import { cwdForSession } from "../session-cwd.js";
import { stoppedOnDialog, type ObservedSession } from "./buildOverview.js";

export type CallsOf = (sessionId: string) => Promise<readonly RecordedCall[]>;

// A directory's remote almost never changes, and the overview is read every few seconds.
const REPO_TTL_MS = 10 * 60_000;
const repos = new Map<string, { atMs: number; repo: Promise<string | null> }>();

function repoOfDir(dir: string): Promise<string | null> {
  const known = repos.get(dir);
  if (known && Date.now() - known.atMs < REPO_TTL_MS) return known.repo;
  const repo = repoForDir(dir).then(
    (found) => found?.repo ?? null,
    () => null,
  );
  repos.set(dir, { atMs: Date.now(), repo });
  return repo;
}

/** The agents running here, and those a restart left in tmux. A shell asks nothing. A survivor's agent is
 *  not recorded, so one counts only when its activity says it ever ran a turn. */
async function runningAgentSessions(): Promise<string[]> {
  const here = [...ptys].filter(([, entry]) => entry.agent !== "shell").map(([id]) => id);
  const survivors = ((await tmuxHeldSessionIdsAsync()) ?? []).filter((id) => !ptys.has(id) && activity.has(id));
  return [...here, ...survivors].filter((id) => !isBackgroundSession(id) && !translationWorkerIds.has(id));
}

async function observe(session: string, callsOf: CallsOf): Promise<ObservedSession> {
  const state = activity.get(session);
  const cwd = cwdForSession(session);
  const blocked = stoppedOnDialog({
    openQuestions: openQuestions.get(session)?.size ?? 0,
    newestHookEvent: lastHookEvent.get(session),
    recordedAsBlocked: blockedOnDialog(state),
  });
  const [repo, question] = await Promise.all([repoOfDir(cwd), blocked ? callsOf(session).then((calls) => openQuestionOf(calls, session)) : null]);
  return {
    session,
    cwd,
    repo,
    title: sessionDisplayName(sessionMemos.get(session), aiTitles.get(session), knownSessions.get(session)?.title, lastPrompts.get(session)),
    working: state?.working === true || (state?.background ?? 0) > 0,
    blocked,
    question,
    answerable: ptys.has(session),
    changedAtMs: state?.at ?? null,
  };
}

export async function observeSessions(callsOf: CallsOf): Promise<ObservedSession[]> {
  await Promise.all([activityStateHydrated, backgroundSessionsHydrated, devTerminalCwdsHydrated, sessionMemosHydrated]);
  const sessions = await runningAgentSessions();
  return Promise.all(sessions.map((session) => observe(session, callsOf)));
}
