// A turn that ended while no server listened (#4230): the session's restored record still says it is working, and no hook
// will correct it before the next turn. The agent's own record of its turns does, read once when the session is attached.
// Only a flag that is still the restored one is corrected, and without a word to the user: the end may be hours old.
import { ENDED_WHILE_DOWN_EVENT } from "../../../common/endedWhileDown.js";
import { activity } from "../registry.js";
import { claudeTranscriptFile } from "../session-home.js";
import { transcriptIdOf } from "../transcript/cleared-transcripts.js";
import { lastTurnEnd } from "../transcript/turn-end.js";
import { readTailRecordsToTheEnd } from "../../infra/fs/jsonl-file.js";
import { noteDialogHook } from "./dialog-record.js";
import { restoredWorkingAt } from "./restored-working.js";
import type { ActivityEffectDeps } from "./apply-activity-effects.js";

export type FinishedTurnDeps = Pick<ActivityEffectDeps, "setWorking" | "setBackground">;

const isRestoredFrom = (sessionId: string, atMs: number): boolean => {
  const restoredAt = restoredWorkingAt(sessionId);
  return restoredAt !== null && restoredAt <= atMs;
};

/** The turn that ended at `atMs` is over. */
export function noteFinishedTurn(sessionId: string, atMs: number, deps: Pick<FinishedTurnDeps, "setWorking">): void {
  noteDialogHook(sessionId, { event: "Stop", at: atMs });
  if (isRestoredFrom(sessionId, atMs)) deps.setWorking(sessionId, false, ENDED_WHILE_DOWN_EVENT);
}

/** For a Claude session just attached to, started in `cwd`. */
export function settleFinishedClaudeTurn(sessionId: string, cwd: string, deps: FinishedTurnDeps): void {
  if (restoredWorkingAt(sessionId) === null) return;
  const transcript = transcriptIdOf(sessionId);
  const end = transcript === null ? null : lastTurnEnd(readTailRecordsToTheEnd(claudeTranscriptFile(cwd, transcript)));
  if (end === null || !isRestoredFrom(sessionId, end.atMs)) return;
  // Before the flag: a session that is idle with nothing in the background can be reaped.
  if (end.backgroundAgents > (activity.get(sessionId)?.background ?? 0)) deps.setBackground(sessionId, end.backgroundAgents, ENDED_WHILE_DOWN_EVENT);
  noteFinishedTurn(sessionId, end.atMs, deps);
}
