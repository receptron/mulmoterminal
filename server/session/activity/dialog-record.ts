// The open dialogs of this server's sessions (#4225): the rule is open-dialogs.ts, the record rides on the
// session's activity, which is what a restart restores.
import { activity, claimActivityOwnership, hiddenSessions, lastHookEvent, openQuestions, permissionAsks, persistActivityState } from "../registry.js";
import type { Activity } from "../types.js";
import { stopWatchingOtherWrites, writeCount } from "../write-to-session.js";
import { nextOpenDialogs, type DialogHook, type OpenDialog } from "./open-dialogs.js";

const NONE: readonly OpenDialog[] = [];

export const openDialogsOf = (sessionId: string): readonly OpenDialog[] => activity.get(sessionId)?.dialogs ?? NONE;

/** Changes with every report of a dialog that opened or is over, and with every key typed: no hook reports an Escape. */
export const dialogMark = (sessionId: string): string => JSON.stringify([lastHookEvent.get(sessionId), openDialogsOf(sessionId), writeCount(sessionId)]);

function setDialogs(sessionId: string, dialogs: readonly OpenDialog[]): void {
  const record: Activity = { ...activity.get(sessionId), dialogs };
  if (dialogs.length === 0) delete record.dialogs;
  activity.set(sessionId, record);
}

function setAndPersist(sessionId: string, dialogs: readonly OpenDialog[]): void {
  setDialogs(sessionId, dialogs);
  claimActivityOwnership(sessionId);
  persistActivityState((id) => hiddenSessions.has(id));
}

export function noteDialogHook(sessionId: string, hook: DialogHook): void {
  const open = openDialogsOf(sessionId);
  const next = nextOpenDialogs(open, hook);
  if (next !== open) setAndPersist(sessionId, next);
}

/** The session is gone. Not persisted, as a reap persists nothing: it also runs while the server shuts down. */
export function dropDialogs(sessionId: string): void {
  if (openDialogsOf(sessionId).length > 0) setDialogs(sessionId, NONE);
}

/** A new process was started under this id: every dialog of the old one went with it. Its question's
 *  call can still read as running, so an answer is held to this record (answerQuestionOnHost.ts). */
export function endDialogsOfOldProcess(sessionId: string): void {
  openQuestions.delete(sessionId);
  permissionAsks.delete(sessionId);
  stopWatchingOtherWrites(sessionId);
  if (openDialogsOf(sessionId).length > 0) setAndPersist(sessionId, NONE);
}
