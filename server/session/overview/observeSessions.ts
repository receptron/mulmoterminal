// What buildOverview needs to know about every session this machine is running (#4225), read from the
// registry, tmux and each directory's git remote.
import { sessionDisplayName } from "../../../common/sessionMemo.js";
import { repoForDir, type DirRepo } from "../../git/forge-support.js";
import { tmuxAvailable, tmuxHeldSessionIdsAsync } from "../../infra/process/tmux.js";
import { blockedOnDialog } from "../activity/activity-transition.js";
import { isAnswered } from "../answerQuestion.js";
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
  permissionAsks,
  ptys,
  sessionMemos,
  sessionMemosHydrated,
  translationWorkerIds,
} from "../registry.js";
import { cwdForSession } from "../session-cwd.js";
import { otherWriteCount, watchedDialog } from "../write-to-session.js";
import type { ObservedSession } from "./buildOverview.js";
import { openDialogOf, type DialogSignals, type OpenDialog, type TimedCall } from "./openDialog.js";

export type CallsOf = (sessionId: string) => Promise<readonly TimedCall[]>;

// A directory's remote almost never changes, and the overview is read every few seconds.
const REPO_TTL_MS = 10 * 60_000;
const repos = new Map<string, { atMs: number; repo: Promise<string | null> }>();

// A remote on a forge this app cannot act on still says which repository it is.
const repoName = (found: DirRepo | null): string | null => (found ? (found.repo ?? `${found.forge.host}/${found.forge.path}`) : null);

function forgetExpiredRepos(nowMs: number): void {
  repos.forEach(({ atMs }, dir) => {
    if (nowMs - atMs >= REPO_TTL_MS) repos.delete(dir);
  });
}

function repoOfDir(dir: string): Promise<string | null> {
  const nowMs = Date.now();
  forgetExpiredRepos(nowMs);
  const known = repos.get(dir);
  if (known) return known.repo;
  const repo = repoForDir(dir).then(repoName, () => null);
  repos.set(dir, { atMs: nowMs, repo });
  return repo;
}

/** The sessions tmux holds. A tmux that could not answer is an error, never "none": the overview would
 *  otherwise say that nothing is waiting. */
async function heldInTmux(): Promise<string[]> {
  const held = await tmuxHeldSessionIdsAsync();
  if (held === null && tmuxAvailable()) throw new Error("tmux could not list its sessions");
  return held ?? [];
}

/** The agents running here, and those a restart left in tmux. A shell asks nothing. A survivor's agent is
 *  not recorded, so one counts only when its activity says it ever ran a turn. */
async function runningAgentSessions(): Promise<string[]> {
  const held = await heldInTmux();
  const here = [...ptys].filter(([, entry]) => entry.agent !== "shell").map(([id]) => id);
  const survivors = held.filter((id) => !ptys.has(id) && activity.has(id));
  return [...here, ...survivors].filter((id) => !isBackgroundSession(id) && !translationWorkerIds.has(id));
}

const signalsOf = (session: string): DialogSignals => ({
  openQuestions: openQuestions.get(session)?.size ?? 0,
  newestHookEvent: lastHookEvent.get(session),
  permissionAsk: permissionAsks.get(session),
  working: activity.get(session)?.working === true,
  recordedAsBlocked: blockedOnDialog(activity.get(session)),
});

/** Whether an answer from here would be typed. The keys are computed for a dialog nobody has touched, so
 *  it must be the one being watched: after a restart nothing says what was typed into it. */
function canAnswer(session: string, dialog: OpenDialog | null): boolean {
  const toolUseId = dialog?.question?.toolUseId;
  if (toolUseId === undefined || !ptys.has(session) || isAnswered(session, toolUseId)) return false;
  return watchedDialog(session) === toolUseId && otherWriteCount(session) === 0;
}

// Everything awaited comes first, so the rest is one moment's reading.
async function observe(session: string, callsOf: CallsOf): Promise<ObservedSession> {
  const cwd = cwdForSession(session);
  const [repo, calls] = await Promise.all([repoOfDir(cwd), callsOf(session)]);
  const state = activity.get(session);
  const dialog = openDialogOf(session, signalsOf(session), calls);
  return {
    session,
    cwd,
    repo,
    title: sessionDisplayName(sessionMemos.get(session), aiTitles.get(session), knownSessions.get(session)?.title, lastPrompts.get(session)),
    working: state?.working === true || (state?.background ?? 0) > 0,
    blocked: dialog !== null,
    question: dialog?.question ?? null,
    answerable: canAnswer(session, dialog),
    waitingSinceMs: dialog ? (dialog.sinceMs ?? state?.at ?? null) : null,
  };
}

export async function observeSessions(callsOf: CallsOf): Promise<ObservedSession[]> {
  await Promise.all([activityStateHydrated, backgroundSessionsHydrated, devTerminalCwdsHydrated, sessionMemosHydrated]);
  const sessions = await runningAgentSessions();
  return Promise.all(sessions.map((session) => observe(session, callsOf)));
}
