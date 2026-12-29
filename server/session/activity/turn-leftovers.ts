// What a finished turn left running, until the next turn (#4386): work the user waits for, or only servers, which never end.
//
// The Stop itself is applied at once and this looks afterwards: asking the machine takes a moment, and a Stop held back for it
// could be applied after the prompt that follows it.
import { ptys } from "../registry.js";
import type { ActivityEffectDeps } from "./apply-activity-effects.js";
import type { ShellVerdicts } from "./background-servers.js";
import type { RunningTasks } from "./background-tasks.js";
import { lookAtShells } from "./look-at-shells.js";

export interface TurnLeftovers {
  tasks: RunningTasks;
  /** False for a turn that failed: its error is on screen, not output to read. */
  hasResult: boolean;
  /** Tells the phone that the turn is finished. */
  push: () => void;
}

export interface LeftoverDeps extends Pick<ActivityEffectDeps, "setWaiting" | "setBackground"> {
  look?: (shells: readonly string[]) => Promise<ShellVerdicts>;
}

// The later looks are for a server that takes a while to start. The idle nudge, a minute after the Stop, is the last one.
export const LOOK_AFTER_MS: readonly number[] = [0, 5_000, 20_000];

const leftovers = new Map<string, TurnLeftovers>();

/** A new turn began, or the session is gone. */
export function forgetLeftovers(sessionId: string): void {
  leftovers.delete(sessionId);
}

const isCurrent = (sessionId: string, left: TurnLeftovers): boolean => leftovers.get(sessionId) === left;

function markDone(deps: LeftoverDeps, sessionId: string, left: TurnLeftovers): void {
  forgetLeftovers(sessionId);
  if (!left.hasResult) return;
  if (!ptys.get(sessionId)?.active) deps.setWaiting(sessionId, true, "Stop");
  left.push();
}

/** `isLastLook`: nothing will look again, so what cannot be told is not waited for. */
async function settle(deps: LeftoverDeps, sessionId: string, left: TurnLeftovers, isLastLook: boolean): Promise<void> {
  const { servers, work, unknown } = await (deps.look ?? lookAtShells)(left.tasks.shells);
  if (!isCurrent(sessionId, left) || work + left.tasks.others > 0) return;
  if (unknown > 0 && !isLastLook) return;
  // The event is left as it is: the row still tells of the Stop that ended the turn.
  deps.setBackground(sessionId, unknown, undefined, servers);
  markDone(deps, sessionId, left);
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

/** Claude Code's idle nudge came while the last turn's tasks are on record as running. `unheard` stands in when that turn was not
 *  heard of here (this server started since), so what it left cannot be told. */
export async function settleAtIdleNudge(deps: LeftoverDeps, sessionId: string, unheard: TurnLeftovers): Promise<void> {
  const left = leftovers.get(sessionId);
  if (left) return settle(deps, sessionId, left, true);
  markDone(deps, sessionId, unheard);
}
