// What a finished turn left running, until the next turn (#4386): work the user waits for, or only servers, which never end.
//
// The Stop itself is applied at once and this looks afterwards: asking the machine takes a moment, and a Stop held back for it
// could be applied after the prompt that follows it.
import { DIALOG_EVENT } from "../../../common/dialogEvent.js";
import { LEFTOVERS_DROPPED_EVENT } from "../../../common/endedWhileDown.js";
import { activity, claimActivityOwnership, hiddenSessions, persistActivityState, ptys } from "../registry.js";
import { blockedOnDialog, hasTasksRunning } from "./activity-transition.js";
import type { Activity } from "../types.js";
import type { ActivityEffectDeps } from "./apply-activity-effects.js";
import type { ShellVerdicts } from "./background-servers.js";
import type { RunningTasks } from "./background-tasks.js";
import { openDialogsOf } from "./dialog-record.js";
import { lookAtShells } from "./look-at-shells.js";

export interface TurnLeftovers {
  tasks: RunningTasks;
  /** Tells the phone that the turn is finished. */
  push: () => void;
  /** The look under way, which one asked for meanwhile shares: each lists every process of the machine. */
  looking?: Promise<ShellVerdicts> | undefined;
}

export interface LeftoverDeps extends Pick<ActivityEffectDeps, "setWaiting" | "setBackground"> {
  look?: (shells: readonly string[]) => Promise<ShellVerdicts>;
}

// The later looks are for a server that takes a while to start.
export const LOOK_AFTER_MS: readonly number[] = [0, 5_000, 20_000, 120_000, 300_000];

const leftovers = new Map<string, TurnLeftovers>();

/** A new turn began. */
export function forgetLeftovers(sessionId: string): void {
  leftovers.delete(sessionId);
}

/** The session is gone. Not persisted, as a reap persists nothing: it also runs while the server shuts down. */
export function endLeftovers(sessionId: string): void {
  forgetLeftovers(sessionId);
  const record = activity.get(sessionId);
  if (record?.resultPending) activity.set(sessionId, { ...record, resultPending: false });
}

function store(sessionId: string, record: Activity): void {
  activity.set(sessionId, record);
  claimActivityOwnership(sessionId);
  persistActivityState((id) => hiddenSessions.has(id));
}

/** A new turn began, or the user moved the session to another conversation: what the last turn said is no news any more, though its
 *  tasks may run on. On the record, so that a restart does not bring it back. */
export function dropPendingResult(sessionId: string): void {
  const record = activity.get(sessionId);
  if (record?.resultPending) store(sessionId, { ...record, resultPending: false });
}

const isCurrent = (sessionId: string, left: TurnLeftovers): boolean => leftovers.get(sessionId) === left;

// A row blocked on a dialog keeps the label that says so.
const droppedLabel = (record: Activity | undefined): string => (blockedOnDialog(record) ? DIALOG_EVENT : LEFTOVERS_DROPPED_EVENT);

/** Nothing of the turn is waited for any more, and `unawaited` tasks of it run on. Told only where the record says it is still to be. */
function finishTurn(deps: LeftoverDeps, sessionId: string, push: () => void, unawaited: number): void {
  forgetLeftovers(sessionId);
  const record = activity.get(sessionId);
  if (!record?.resultPending || openDialogsOf(sessionId).length > 0) {
    deps.setBackground(sessionId, 0, droppedLabel(record), unawaited);
    return;
  }
  deps.setBackground(sessionId, 0, "Stop", unawaited);
  if (!ptys.get(sessionId)?.active) deps.setWaiting(sessionId, true, "Stop");
  push();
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
  if (unknown === 0 || isNudge) finishTurn(deps, sessionId, left.push, servers + unknown);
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

/** Claude Code's idle nudge came over what the last turn left. Nothing to do in a turn, or once nothing is waited for. With nothing
 *  known here of what was left (this server started since, or a later Stop gave no list), it cannot be told. */
export async function settleAtIdleNudge(deps: LeftoverDeps, sessionId: string, push: () => void): Promise<void> {
  const { working, background = 0, unawaited = 0 } = activity.get(sessionId) ?? {};
  if (working || background === 0) return;
  const left = leftovers.get(sessionId);
  if (left) return settle(deps, sessionId, left, true);
  finishTurn(deps, sessionId, push, background + unawaited);
}

/** A Stop that gives no list is told of at once, so what an earlier one left is not waited for any longer. */
export function stopWaitingForEarlierTasks(deps: LeftoverDeps, sessionId: string): void {
  const { background = 0, unawaited = 0 } = activity.get(sessionId) ?? {};
  if (background > 0) deps.setBackground(sessionId, 0, "Stop", background + unawaited);
}

/** The end of a turn, heard after its session was closed. Told to nobody: a row published now would bring the closed session back. */
export function endTurnOfClosed(sessionId: string, event?: string): void {
  const record = activity.get(sessionId);
  if (!record || !(record.working || record.presumedIdle || hasTasksRunning(record))) return;
  const next: Activity = { ...record, working: false, background: 0, unawaited: 0, resultPending: false, event: event ?? record.event ?? null, at: Date.now() };
  delete next.presumedIdle;
  store(sessionId, next);
}

/** A new process was started under this id: the tasks of the old one are not its own. */
export function endLeftoversOfOldProcess(sessionId: string): void {
  forgetLeftovers(sessionId);
  const record = activity.get(sessionId);
  if (!hasTasksRunning(record)) return;
  store(sessionId, { ...record, background: 0, unawaited: 0, resultPending: false, event: droppedLabel(record) });
}
