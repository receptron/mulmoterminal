// What buildOverview needs to know about every session this machine is running (#4225), read from the
// registry, tmux and each directory's git remote.
import { sessionDisplayName } from "../../../common/sessionMemo.js";
import { repoForDir, type DirRepo } from "../../git/forge-support.js";
import { tmuxAvailable, tmuxHeldSessionIdsAsync } from "../../infra/process/tmux.js";
import { openDialogsOf } from "../activity/dialog-record.js";
import type { OpenDialog } from "../activity/open-dialogs.js";
import { isAnswered } from "../answerQuestion.js";
import { isLiveQuestion } from "../answerQuestionOnHost.js";
import {
  activity,
  activityStateHydrated,
  aiTitles,
  backgroundSessionsHydrated,
  devTerminalCwdsHydrated,
  isBackgroundSession,
  knownSessions,
  lastPrompts,
  ptys,
  sessionMemos,
  sessionMemosHydrated,
  translationWorkerIds,
} from "../registry.js";
import { cwdForSession } from "../session-cwd.js";
import { lastWriteMs, otherWriteCount } from "../write-to-session.js";
import type { AskedQuestion } from "../../../common/askUser.js";
import { openQuestionOf, type AskQuestionEvent, type RecordedCall } from "../../../common/askQuestion.js";
import type { ObservedSession, ProjectRepo } from "./buildOverview.js";
import { dismissedOn, screenDecides, type DialogClock } from "./dismissedDialog.js";

/** What is read about a session beyond this process's own records. */
export interface SessionReads {
  callsOf: (sessionId: string) => Promise<readonly RecordedCall[]>;
  /** The visible screen, or null when it cannot be read. */
  screenOf: (sessionId: string) => Promise<string | null>;
  /** Every question put with askUser that waits for its answer. */
  asked: () => Promise<readonly AskedQuestion[]>;
}

// A directory's remote almost never changes, and the overview is read every few seconds.
const REPO_TTL_MS = 10 * 60_000;
const repos = new Map<string, { atMs: number; repo: Promise<ProjectRepo | null> }>();

// A remote on a forge this app cannot act on still says which repository it is, but not whether that server
// tells two spellings apart, so there each spelling is its own.
function projectRepoOf(found: DirRepo | null): ProjectRepo | null {
  if (!found) return null;
  if (found.repo !== null) return { key: found.repo.toLowerCase(), name: found.repo };
  const name = `${found.forge.host}/${found.forge.path}`;
  return { key: name, name };
}

function forgetExpiredRepos(nowMs: number): void {
  repos.forEach(({ atMs }, dir) => {
    if (nowMs - atMs >= REPO_TTL_MS) repos.delete(dir);
  });
}

function repoOfDir(dir: string): Promise<ProjectRepo | null> {
  const nowMs = Date.now();
  const known = repos.get(dir);
  if (known) return known.repo;
  const repo = repoForDir(dir).then(projectRepoOf, () => null);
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

/** The agents running here, and those a restart left in tmux. A shell asks nothing. A survivor counts
 *  only when its activity says it ever ran a turn: one that did not is stopped on nothing. */
async function runningAgentSessions(): Promise<string[]> {
  const held = await heldInTmux();
  const here = [...ptys].filter(([, entry]) => entry.agent !== "shell").map(([id]) => id);
  const survivors = held.filter((id) => !ptys.has(id) && activity.has(id));
  return [...here, ...survivors].filter((id) => !isBackgroundSession(id) && !translationWorkerIds.has(id));
}

const HOST_STARTED_MS = Date.now() - process.uptime() * 1000;
const clockOf = (session: string): DialogClock => ({ hostStartedMs: HOST_STARTED_MS, lastWriteMs: lastWriteMs(session) });

// What the screen last said, for the read that cannot see it.
const lastSeenGone = new WeakSet<OpenDialog>();

function isGone(screen: string | null, dialog: OpenDialog): boolean {
  const dismissed = dismissedOn(screen);
  if (dismissed === true) lastSeenGone.add(dialog);
  if (dismissed === false) lastSeenGone.delete(dialog);
  return lastSeenGone.has(dialog);
}

/** The open dialogs the screen shows are gone. */
async function dismissedDialogs(session: string, screenOf: SessionReads["screenOf"]): Promise<ReadonlySet<OpenDialog>> {
  const inQuestion = openDialogsOf(session).filter((dialog) => screenDecides(dialog, clockOf(session)));
  if (inQuestion.length === 0) return new Set();
  const screen = await screenOf(session).catch(() => null);
  return new Set(inQuestion.filter((dialog) => isGone(screen, dialog)));
}

/** The dialogs the session is stopped on now. */
export async function standingDialogs(session: string, screenOf: SessionReads["screenOf"]): Promise<OpenDialog[]> {
  const dismissed = await dismissedDialogs(session, screenOf);
  return openDialogsOf(session).filter((dialog) => !dismissed.has(dialog));
}

/** The question on screen as its call recorded it. Another call than the dialog's is an older question. */
function questionOf(session: string, dialogs: readonly OpenDialog[], calls: readonly RecordedCall[]): AskQuestionEvent | null {
  const recorded = openQuestionOf(calls, session);
  return dialogs.some((dialog) => dialog.toolUseId !== undefined && dialog.toolUseId === recorded?.toolUseId) ? recorded : null;
}

/** Whether an answer from here would be typed. The keys are computed for a dialog nobody has touched. */
function canAnswer(session: string, question: AskQuestionEvent | null): boolean {
  if (question === null || !ptys.has(session) || isAnswered(session, question.toolUseId)) return false;
  return isLiveQuestion(session, question.toolUseId) && otherWriteCount(session) === 0;
}

// Everything awaited comes first, so the rest is one moment's reading: a dialog that opened meanwhile is not
// among the dismissed ones.
async function observe(session: string, asked: AskedQuestion | null, { callsOf, screenOf }: SessionReads): Promise<ObservedSession> {
  const asks = openDialogsOf(session).some(({ kind }) => kind === "question");
  const cwd = cwdForSession(session);
  const [repo, calls, dismissed] = await Promise.all([repoOfDir(cwd), asks ? callsOf(session) : [], dismissedDialogs(session, screenOf)]);
  const state = activity.get(session);
  const dialogs = openDialogsOf(session).filter((dialog) => !dismissed.has(dialog));
  const question = questionOf(session, dialogs, calls);
  return {
    session,
    cwd,
    repo,
    title: sessionDisplayName(sessionMemos.get(session), aiTitles.get(session), knownSessions.get(session)?.title, lastPrompts.get(session)),
    working: state?.working === true || (state?.background ?? 0) > 0,
    blocked: dialogs.length > 0,
    question,
    answerable: canAnswer(session, question),
    waitingSinceMs: dialogs.length > 0 ? Math.min(...dialogs.map(({ at }) => at)) : null,
    asked,
  };
}

export async function observeSessions(reads: SessionReads): Promise<ObservedSession[]> {
  await Promise.all([activityStateHydrated, backgroundSessionsHydrated, devTerminalCwdsHydrated, sessionMemosHydrated]);
  const [running, asked] = await Promise.all([runningAgentSessions(), reads.asked()]);
  const askedBy = new Map(asked.map((question) => [question.session, question]));
  // A question outlives its agent's process: opening the terminal resumes the session it is answered in.
  const sessions = [...new Set([...running, ...askedBy.keys()])];
  forgetExpiredRepos(Date.now());
  return Promise.all(sessions.map((session) => observe(session, askedBy.get(session) ?? null, reads)));
}
