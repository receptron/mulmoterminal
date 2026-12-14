// Wiring a codex session's rollout tail to its activity flags: the filesystem side of
// codex-activity-watch, plus the translation from a turn boundary to the same effects
// claude's hooks produce. Kept out of the spawner so starting a PTY stays about starting
// a PTY.

import { promises as fs } from "node:fs";
import { HOOK_EVENT_FOR, boundaryOutcome, type CodexTurnBoundary } from "../../agents/codex/codex-activity.js";
import type { PushKind } from "../../../common/pushKinds.js";
import { notifyTaskFinished } from "./task-push.js";
import { watchCodexActivity } from "./codex-activity-watch.js";
import { lastHookEvent } from "../registry.js";
import { applyActivityEffects, type ActivityEffectDeps } from "./apply-activity-effects.js";
import { runCompletionHook } from "./completion-hooks.js";
import { claimTurnEnd } from "./codex-run-ownership.js";
import { messageOf } from "../../errors.js";

export interface CodexActivityTrackDeps extends ActivityEffectDeps {
  /** Is this session the user's actively-viewed pane? Suppresses the attention flag. */
  isActive: () => boolean;
  /** Tell an open prompts pane that this session's list just grew. Codex reaches it from a turn
   *  START, which is the closest thing its rollout reports to "the user typed something"
   *  (common/promptChannel.ts). */
  publishPromptSubmitted: (sessionId: string) => void;
  /** Which port this host's UI answers on, so a notification can open it. */
  uiPort: string;
  /** False once THIS pty is gone. Must identify the pty, not just its session id: a
   *  session reaped and respawned under the same id within one poll would otherwise
   *  leave this tail running beside the new one, reporting every boundary twice. */
  isAlive: () => boolean;
}

const readSliceOf =
  (file: string) =>
  async (from: number, to: number): Promise<string> => {
    const handle = await fs.open(file, "r");
    try {
      const buf = Buffer.alloc(to - from);
      const { bytesRead } = await handle.read(buf, 0, buf.length, from);
      return buf.subarray(0, bytesRead).toString("utf8");
    } finally {
      await handle.close();
    }
  };

const sizeOf = (file: string) => async (): Promise<number | null> => {
  try {
    return (await fs.stat(file)).size;
  } catch {
    return null; // not written yet, or removed under us
  }
};

/** What one turn boundary does. Exported for its spec: the tail loop around it needs a real file
 *  and a poll interval, and what has actually broken twice is this — which side effects fire on
 *  which boundary — not the tailing. */
export function applyBoundary(sessionId: string, boundary: CodexTurnBoundary, deps: CodexActivityTrackDeps, rolloutFile?: string): void {
  const event = HOOK_EVENT_FOR[boundary];
  // A turn boundary is codex's hook here: it moves the newest event on, as /api/hook does for the others (#3413).
  lastHookEvent.set(sessionId, event);
  // BOTH boundaries, and not derived from the effects below: a `setWorking` that does not move the
  // flag publishes nothing, so reading the pane's signal off the activity row loses the prompt that
  // starts a turn while one is already open (#1749).
  //
  // Both, because when codex flushes the `user_message` its rollout carries is not something this
  // repo has measured — last-turn.ts says it writes "lazily" and skips an in-flight turn on that
  // basis. If that is right, only `completed` finds the prompt and the start publish is a wasted
  // reload; if it is wrong, `started` shows it immediately and `completed` refreshes a list that is
  // already correct. One of them is redundant and neither is harmful, which is the shape to pick
  // when the premise cannot be checked cheaply — the pane is debounced, so a turn costs one extra
  // read of a file it was going to read anyway (Codex).
  deps.publishPromptSubmitted(sessionId);
  const { effects, push } = boundaryOutcome(boundary, deps.isActive());
  applyActivityEffects(deps, sessionId, effects, event);
  // Nothing to hand over: a blocked turn arrives through the hook route instead (codex-hook.ts),
  // and a finished turn's reply is read back out of the rollout.
  if (boundary === "started") {
    if (push) void notifyTaskFinished(sessionId, push, { message: "" }, deps.uiPort);
    return;
  }
  void settleTurnEnd(sessionId, boundary === "aborted", push, deps.uiPort, rolloutFile).catch((err) => console.error(`[completion-hook] ${messageOf(err)}`));
}

/** A turn's end: its phone push, and the session's one-shot completion hook (a scheduled run's
 *  recorder) as claude's Stop route reaches it. An interrupted turn is the only end the rollout tells
 *  apart from a finished one. A session started to type a known prompt does neither from a rollout
 *  that is not its own (codex-run-ownership.ts): the push would send another chat's reply under its
 *  name, and the hook would record a run that never happened. Only its first end reaches the hook. */
export async function settleTurnEnd(
  sessionId: string,
  didError: boolean,
  push: PushKind | null,
  uiPort: string,
  rolloutFile: string | undefined,
): Promise<void> {
  const claim = claimTurnEnd(sessionId, rolloutFile);
  if (claim.kind !== "unexpected" && !(await claim.owned)) {
    if (claim.kind === "first") {
      console.warn(`[completion-hook] codex session ${sessionId}: the rollout it was attributed does not start with its prompt; not reported from it`);
    }
    return;
  }
  if (push) void notifyTaskFinished(sessionId, push, { message: "" }, uiPort);
  if (claim.kind !== "later") await runCompletionHook(sessionId, { didError });
}

// Start tailing; it stops on its own once the session is gone. `startAtEnd` skips a
// resumed rollout's history — replaying it would flag the cell from turns that finished
// days ago. `restoreOpenTurn` is the reattach exception to that skip: a turn the file
// leaves OPEN is what the surviving process is doing right now (see CodexActivityDeps).
export function trackCodexActivity(
  sessionId: string,
  file: string,
  mode: { startAtEnd: boolean; restoreOpenTurn?: boolean },
  deps: CodexActivityTrackDeps,
): void {
  watchCodexActivity({
    fileSize: sizeOf(file),
    readSlice: readSliceOf(file),
    onBoundary: (boundary) => applyBoundary(sessionId, boundary, deps, file),
    isAlive: deps.isAlive,
    startAtEnd: mode.startAtEnd,
    restoreOpenTurn: mode.restoreOpenTurn ?? false,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }).catch(() => {}); // a rollout that vanishes mid-session just stops reporting
}
