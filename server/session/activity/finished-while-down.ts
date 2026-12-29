// A turn that ended while no server listened (#4230): the session's restored record still says it is working, and no hook
// will correct it before the next turn. The agent's own record of its turns does, read once when the session is attached.
// Only a flag that is still the restored one is corrected, and without a word to the user: the end may be hours old.
import { ENDED_WHILE_DOWN_EVENT } from "../../../common/endedWhileDown.js";
import { activity } from "../registry.js";
import { claudeTranscriptFile } from "../session-home.js";
import { transcriptIdOf } from "../transcript/cleared-transcripts.js";
import { lastTurnEnd } from "../transcript/turn-end.js";
import { readTailRecordsToTheEnd } from "../../infra/fs/jsonl-file.js";
import { noteDialogHook, openDialogsOf } from "./dialog-record.js";
import { blockedOnDialog } from "./activity-transition.js";
import { notePresumedIdle } from "./presumed-idle.js";
import { restoredWorkingAt } from "./restored-working.js";
import type { ActivityEffectDeps } from "./apply-activity-effects.js";

export type FinishedTurnDeps = Pick<ActivityEffectDeps, "setWorking" | "setWaiting" | "setBackground">;

const isRestoredFrom = (sessionId: string, atMs: number): boolean => {
  const restoredAt = restoredWorkingAt(sessionId);
  return restoredAt !== null && restoredAt <= atMs;
};

/** The turn that ended at `atMs` is over, with `backgroundAgents` of its agents known to run on. */
export function noteFinishedTurn(sessionId: string, atMs: number, deps: FinishedTurnDeps, backgroundAgents = 0): void {
  // Asked first: each change below puts its own label where the dialog's is.
  const wasAsking = blockedOnDialog(activity.get(sessionId));
  noteDialogHook(sessionId, { event: "Stop", at: atMs });
  // One that the end did not close was asked later, or by a subagent: the session waits for the user, and says so already.
  if (!isRestoredFrom(sessionId, atMs) || openDialogsOf(sessionId).length > 0) return;
  notePresumedIdle(sessionId);
  // What it asked is over with the turn, so it is no longer waiting for the user. An unread turn before that one still is.
  if (wasAsking) deps.setWaiting(sessionId, false, ENDED_WHILE_DOWN_EVENT);
  const { background = 0, unawaited = 0 } = activity.get(sessionId) ?? {};
  if (backgroundAgents > background) deps.setBackground(sessionId, backgroundAgents, ENDED_WHILE_DOWN_EVENT, unawaited);
  deps.setWorking(sessionId, false, ENDED_WHILE_DOWN_EVENT);
}

export interface AttachedClaude {
  /** Its hooks come to this server. If not, its next turn would not be heard of here, and it would be shown as idle in the middle of it. */
  hooksComeHere: () => boolean;
  /** It says that it is in this conversation: it may have moved on to another while no server was there to be told. */
  isIn: (conversation: string) => Promise<boolean>;
}

/** For a Claude session just attached to, started in `cwd`. */
export async function settleFinishedClaudeTurn(sessionId: string, cwd: string, deps: FinishedTurnDeps, claude: AttachedClaude): Promise<void> {
  if (restoredWorkingAt(sessionId) === null || !claude.hooksComeHere()) return;
  const transcript = transcriptIdOf(sessionId);
  if (transcript === null || !(await claude.isIn(transcript)) || transcriptIdOf(sessionId) !== transcript) return;
  const end = lastTurnEnd(readTailRecordsToTheEnd(claudeTranscriptFile(cwd, transcript)));
  if (end === null || !isRestoredFrom(sessionId, end.atMs)) return;
  noteFinishedTurn(sessionId, end.atMs, deps, end.backgroundAgents);
}
