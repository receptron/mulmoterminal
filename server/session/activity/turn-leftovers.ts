// What a finished turn left running, until the next turn (#4386): work the user waits for, or only servers, which never end.
//
// The Stop itself is applied at once and this looks afterwards: asking the machine takes a moment, and a Stop held back for it
// could be applied after the prompt that follows it.
import { activity, claimActivityOwnership, hiddenSessions, persistActivityState, ptys } from "../registry.js";
import { hasTasksRunning } from "./activity-transition.js";
import type { ActivityEffectDeps } from "./apply-activity-effects.js";
import type { ShellVerdicts } from "./background-servers.js";
import { NO_TASKS, type RunningTasks } from "./background-tasks.js";
import { openDialogsOf } from "./dialog-record.js";
import { lookAtShells } from "./look-at-shells.js";

export interface TurnLeftovers {
  tasks: RunningTasks;
  /** Whether the end of the wait is news: not for a turn that failed (its error is on screen), nor once the user moved the session to
   *  another conversation. */
  hasResult: boolean;
  /** Tells the phone that the turn is finished. */
  push: () => void;
  /** The look under way, which one asked for meanwhile shares: each lists every process of the machine. */
  looking?: Promise<ShellVerdicts> | undefined;
}

export interface LeftoverDeps extends Pick<ActivityEffectDeps, "setWaiting" | "setBackground"> {
  look?: (shells: readonly string[]) => Promise<ShellVerdicts>;
}

/** The label of a row whose tasks are no longer waited for, without news: it is no Stop, so it makes no sound. */
export const LEFTOVERS_DROPPED_EVENT = "LeftoversDropped";

// The later looks are for a server that takes a while to start.
export const LOOK_AFTER_MS: readonly number[] = [0, 5_000, 20_000, 120_000, 300_000];

const leftovers = new Map<string, TurnLeftovers>();

/** A new turn began, or the session is gone. */
export function forgetLeftovers(sessionId: string): void {
  leftovers.delete(sessionId);
}

/** The user moved the session to another conversation: what the last turn said is not of this one, though its tasks run on. */
export function dropLeftoverResult(sessionId: string): void {
  const left = leftovers.get(sessionId);
  if (left) left.hasResult = false;
}

const isCurrent = (sessionId: string, left: TurnLeftovers): boolean => leftovers.get(sessionId) === left;

/** The turn is over, and `unawaited` tasks of it run on. */
function finishTurn(deps: LeftoverDeps, sessionId: string, left: TurnLeftovers, unawaited: number): void {
  forgetLeftovers(sessionId);
  if (!left.hasResult || openDialogsOf(sessionId).length > 0) {
    // A row that waits for the user keeps the label that says what for.
    const label = activity.get(sessionId)?.waiting ? undefined : LEFTOVERS_DROPPED_EVENT;
    deps.setBackground(sessionId, 0, label, unawaited);
    return;
  }
  deps.setBackground(sessionId, 0, "Stop", unawaited);
  if (!ptys.get(sessionId)?.active) deps.setWaiting(sessionId, true, "Stop");
  left.push();
}

function lookOnce(deps: LeftoverDeps, left: TurnLeftovers): Promise<ShellVerdicts> {
  left.looking ??= (deps.look ?? lookAtShells)(left.tasks.shells).finally(() => {
    left.looking = undefined;
  });
  return left.looking;
}

/** `isNudge`: Claude Code says its input box sat idle, so what cannot be told is not waited for any longer. */
async function settle(deps: LeftoverDeps, sessionId: string, left: TurnLeftovers, isNudge: boolean): Promise<void> {
  const { servers, work, unknown } = await lookOnce(deps, left);
  if (!isCurrent(sessionId, left) || work + left.tasks.others > 0) return;
  if (unknown === 0 || isNudge) finishTurn(deps, sessionId, left, servers + unknown);
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms).unref());

/** A turn ended with `left` still running. Resolves once it is settled or superseded, or after the last timed look. */
export async function watchLeftovers(deps: LeftoverDeps, sessionId: string, left: TurnLeftovers): Promise<void> {
  leftovers.set(sessionId, left);
  // Subagents are work whatever the shells are, and the turn that reports one brings a new Stop.
  if (left.tasks.others > 0) return;
  let waitedMs = 0;
  for (const atMs of LOOK_AFTER_MS) {
    if (atMs > waitedMs) await pause(atMs - waitedMs);
    waitedMs = atMs;
    if (isCurrent(sessionId, left)) await settle(deps, sessionId, left, false);
    if (!isCurrent(sessionId, left)) return;
  }
}

/** Claude Code's idle nudge came over what the last turn left. Nothing to do in a turn, or once nothing is waited for: the user was
 *  told then. With no Stop heard here this server started since: what was left cannot be told, and the record says how the turn ended. */
export async function settleAtIdleNudge(deps: LeftoverDeps, sessionId: string, push: () => void): Promise<void> {
  const { working, background = 0, unawaited = 0, event } = activity.get(sessionId) ?? {};
  if (working || background === 0) return;
  const left = leftovers.get(sessionId);
  if (left) return settle(deps, sessionId, left, true);
  finishTurn(deps, sessionId, { tasks: NO_TASKS, hasResult: event !== "StopFailure", push }, background + unawaited);
}

/** A new process was started under this id: the tasks of the old one are not its own. */
export function endLeftoversOfOldProcess(sessionId: string): void {
  forgetLeftovers(sessionId);
  const record = activity.get(sessionId);
  if (!hasTasksRunning(record)) return;
  activity.set(sessionId, { ...record, background: 0, unawaited: 0 });
  claimActivityOwnership(sessionId);
  persistActivityState((id) => hiddenSessions.has(id));
}
