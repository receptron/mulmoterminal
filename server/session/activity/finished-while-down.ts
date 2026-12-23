// A turn that ended while no server listened (#4230): the session's restored record still says it is working, and no hook
// will correct it before the next turn. The agent's own record of its turns does, read once when the session is attached.
// Only the flag is corrected: no notification and no unread mark, since the end may be hours old.
import { activity, lastHookEvent } from "../registry.js";
import { claudeTranscriptFile } from "../session-home.js";
import { transcriptIdOf } from "../transcript/cleared-transcripts.js";
import { lastTurnEnd } from "../transcript/turn-end.js";
import { readTailRecords } from "../../infra/fs/jsonl-file.js";
import { noteDialogHook } from "./dialog-record.js";
import type { ActivityEffectDeps } from "./apply-activity-effects.js";

export type FinishedTurnDeps = Pick<ActivityEffectDeps, "setWorking" | "setBackground">;

const TURN_END_EVENT = "Stop";

/** The turn that ended at `atMs` is over. A flag set since belongs to another one. */
export function noteFinishedTurn(sessionId: string, atMs: number, deps: Pick<FinishedTurnDeps, "setWorking">): void {
  noteDialogHook(sessionId, { event: TURN_END_EVENT, at: atMs });
  const state = activity.get(sessionId);
  if (state?.working === true && (state.at ?? 0) <= atMs) deps.setWorking(sessionId, false, TURN_END_EVENT);
}

/** For a Claude session just attached to. A hook heard since the start says more than the transcript, which can be behind it. */
export function settleFinishedClaudeTurn(sessionId: string, cwd: string, deps: FinishedTurnDeps): void {
  const state = activity.get(sessionId);
  if (state?.working !== true || lastHookEvent.has(sessionId)) return;
  const transcript = transcriptIdOf(sessionId);
  const end = transcript === null ? null : lastTurnEnd(readTailRecords(claudeTranscriptFile(cwd, transcript)));
  if (end === null || end.atMs < (state.at ?? 0)) return;
  // Before the flag: a session that is idle with nothing in the background can be reaped.
  if (end.backgroundAgents > (state.background ?? 0)) deps.setBackground(sessionId, end.backgroundAgents, TURN_END_EVENT);
  noteFinishedTurn(sessionId, Math.max(end.atMs, activity.get(sessionId)?.at ?? 0), deps);
}
