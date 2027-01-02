// Wiring a codex session's rollout tail to its activity flags: the filesystem side of
// codex-activity-watch, plus the translation from a turn boundary to the same effects
// claude's hooks produce. Kept out of the spawner so starting a PTY stays about starting
// a PTY.

import { ENDED_WHILE_DOWN_EVENT } from "../../../common/endedWhileDown.js";
import { DIALOG_EVENT } from "../../../common/dialogEvent.js";
import { promises as fs } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import { HOOK_EVENT_FOR, boundaryOutcome, type CodexTurnBoundary, type TimedTurnBoundary } from "../../agents/codex/codex-activity.js";
import { notifyTaskFinished } from "./task-push.js";
import { watchCodexActivity } from "./codex-activity-watch.js";
import type { ReadRollout, ReadSlice } from "./codex-rollout-scan.js";
import { activity, activityStateHydrated, lastHookEvent } from "../registry.js";
import { blockedOnDialog } from "./activity-transition.js";
import { noteTurnHeard, restoredWorkingAt } from "./restored-working.js";
import { noteDialogHook, openDialogsOf } from "./dialog-record.js";
import { noteFinishedTurn } from "./finished-while-down.js";
import { applyActivityEffects, type ActivityEffectDeps } from "./apply-activity-effects.js";
import { runCompletionHook } from "./completion-hooks.js";
import { hasErrnoCode, messageOf } from "../../errors.js";

export interface CodexActivityTrackDeps extends ActivityEffectDeps {
  /** Is this session the user's actively-viewed pane? Suppresses the attention flag. */
  isActive: () => boolean;
  /** Tell an open prompts pane that this session's list just grew. Codex reaches it from a turn
   *  START, which is the closest thing its rollout reports to "the user typed something"
   *  (common/promptChannel.ts). */
  publishPromptSubmitted: (sessionId: string) => void;
  /** The rollout grew: codex is at work, whatever the record says (quiet-watch.ts). */
  noteReport?: ((sessionId: string, agoMs?: number) => void) | undefined;
  /** Which port this host's UI answers on, so a notification can open it. */
  uiPort: string;
  /** False once THIS pty is gone. Must identify the pty, not just its session id: a
   *  session reaped and respawned under the same id within one poll would otherwise
   *  leave this tail running beside the new one, reporting every boundary twice. */
  isAlive: () => boolean;
  /** Its approvals are posted to this server. If not, another one keeps its record, and a turn that ended is that one's to correct. */
  hooksComeHere: () => boolean;
}

// A read may bring less than was asked for. Taken for the whole, what is there could end on a turn that is long over.
// Null when the file has got shorter than that: the range is to be asked for again.
const readSliceOf =
  (handle: FileHandle): ReadSlice =>
  async (from, to) => {
    const buf = Buffer.alloc(to - from);
    let filled = 0;
    while (filled < buf.length) {
      const { bytesRead } = await handle.read(buf, filled, buf.length - filled, from + filled);
      if (bytesRead === 0) return null;
      filled += bytesRead;
    }
    return buf.toString("utf8");
  };

export const readRolloutOf =
  (file: string): ReadRollout =>
  async (scan) => {
    const handle = await fs.open(file, "r");
    try {
      return await scan(readSliceOf(handle));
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

// Nothing tailed the rollout while the session had no terminal here, so what codex added then is told by the file's own time.
const noteLastWrite = async (sessionId: string, file: string, deps: CodexActivityTrackDeps): Promise<void> => {
  try {
    const { mtimeMs } = await fs.stat(file);
    if (deps.isAlive()) deps.noteReport?.(sessionId, Math.max(0, Date.now() - mtimeMs));
  } catch {
    // Not there: nothing was added.
  }
};

// By when codex wrote it: the approval hook arrives at once and the rollout is polled, so a turn's start can
// be read after the approval asked in it.
const noteBoundaryForDialogs = (sessionId: string, boundary: CodexTurnBoundary, atMs: number | null): void =>
  noteDialogHook(sessionId, { event: HOOK_EVENT_FOR[boundary], at: atMs ?? Date.now() });

/** What one turn boundary does. Exported for its spec: the tail loop around it needs a real file
 *  and a poll interval, and what has actually broken twice is this — which side effects fire on
 *  which boundary — not the tailing. */
export function applyBoundary(sessionId: string, boundary: CodexTurnBoundary, deps: CodexActivityTrackDeps, atMs: number | null = null): void {
  noteTurnHeard(sessionId);
  noteBoundaryForDialogs(sessionId, boundary, atMs);
  // A turn boundary is codex's hook here: it moves the newest event on, as /api/hook does for the others (#3413).
  lastHookEvent.set(sessionId, HOOK_EVENT_FOR[boundary]);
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
  // An approval asked in this turn can be here before its start is read: a row that shows the session stopped on it goes on doing so.
  const isStoppedOnIt = boundary === "started" && openDialogsOf(sessionId).length > 0 && blockedOnDialog(activity.get(sessionId));
  const label = isStoppedOnIt ? DIALOG_EVENT : HOOK_EVENT_FOR[boundary];
  applyActivityEffects(deps, sessionId, effects, label);
  // Nothing to hand over: a blocked turn arrives through the hook route instead (codex-hook.ts),
  // and a finished turn's reply is read back out of the rollout.
  if (push) void notifyTaskFinished(sessionId, push, { message: "" }, deps.uiPort);
  // The turn's end reaches a registered one-shot hook (a scheduled run's recorder) as claude's Stop
  // route does. An interrupted turn is the only end the rollout tells apart from a finished one.
  if (boundary !== "started") {
    void runCompletionHook(sessionId, { didError: boundary === "aborted" }, "codex-rollout").catch((err) =>
      console.error(`[completion-hook] ${messageOf(err)}`),
    );
  }
}

const HOST_STARTED_MS = Date.now() - process.uptime() * 1000;

// It ended before this server looked, so only what is still shown of it is corrected.
async function noteSkippedEnd(sessionId: string, { boundary, atMs }: TimedTurnBoundary, deps: CodexActivityTrackDeps): Promise<void> {
  await activityStateHydrated;
  if (!deps.isAlive()) return; // attached anew meanwhile: that watcher's to say
  const wasAsking = openDialogsOf(sessionId).length > 0;
  const isToCorrect = atMs !== null && restoredWorkingAt(sessionId) !== null && deps.hooksComeHere();
  if (isToCorrect) noteFinishedTurn(sessionId, atMs, deps);
  // With no time of its own it may be older than any approval this server heard of, and ends none of those.
  else noteBoundaryForDialogs(sessionId, boundary, atMs ?? HOST_STARTED_MS);
  // An approval that was answered while its watcher was lost: nothing else would take its label off the newest hook.
  if (wasAsking && openDialogsOf(sessionId).length === 0) lastHookEvent.set(sessionId, ENDED_WHILE_DOWN_EVENT);
}

// A rollout that vanishes mid-session just stops reporting. Anything else leaves the cell's flags frozen for the
// rest of the session, and this line is the only sign of it.
const logTailFailure = (sessionId: string, file: string, err: unknown): void => {
  if (hasErrnoCode(err) && err.code === "ENOENT") return;
  console.error(`[codex-activity] stopped following session ${sessionId} (${file}): ${messageOf(err)}`);
};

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
    readRollout: readRolloutOf(file),
    onAppended: () => deps.noteReport?.(sessionId),
    onSkipping: () => void noteLastWrite(sessionId, file, deps),
    onBoundary: (boundary, atMs) => applyBoundary(sessionId, boundary, deps, atMs),
    onSkippedEnd: (boundary, atMs) => void noteSkippedEnd(sessionId, { boundary, atMs }, deps),
    isAlive: deps.isAlive,
    startAtEnd: mode.startAtEnd,
    restoreOpenTurn: mode.restoreOpenTurn ?? false,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }).catch((err) => logTailFailure(sessionId, file, err));
}
