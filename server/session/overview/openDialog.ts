// Whether a session is stopped on the user, on what, and since when (#4225). Pure: the caller hands in
// what the hooks, the persisted activity and the tool-call record say.
import { lastCallOf, openQuestionOf, type AskQuestionEvent, type RecordedCall } from "../../../common/askQuestion.js";
import { waitingOnPermission } from "../../routes/issueSessionWatch.js";

export type TimedCall = RecordedCall & { at?: number | undefined };

export interface DialogSignals {
  openQuestions: number;
  /** Undefined until this process hears a hook from the session, as after a restart. */
  newestHookEvent: string | undefined;
  /** A permission request is still open, though another agent's hook may be the newest. */
  permissionOpen: boolean;
  /** The subagent that made the newest permission request, if one did. */
  permissionAgentId: string | undefined;
  working: boolean;
  /** This process has seen the session submit a prompt. */
  prompted: boolean;
  /** What the persisted activity says: stopped on a dialog. */
  recordedAsBlocked: boolean;
}

export interface OpenDialog {
  /** Null for a dialog only the terminal can answer. */
  question: AskQuestionEvent | null;
  sinceMs: number | null;
}

// A question asked before a restart is in no set of open ones, and the attention mark is gone once the
// cell was viewed. The record still has it running, and it is over once its turn ended or another began.
const outlivedRestart = (signals: DialogSignals, question: AskQuestionEvent | null): boolean => question !== null && signals.working && !signals.prompted;

function isStopped(signals: DialogSignals, question: AskQuestionEvent | null): boolean {
  if (signals.openQuestions > 0 || signals.permissionOpen || outlivedRestart(signals, question)) return true;
  // The recorded activity can keep saying "blocked" after the dialog was answered, until the turn moves on.
  return signals.newestHookEvent === undefined ? signals.recordedAsBlocked : waitingOnPermission(signals.newestHookEvent);
}

/** The dialog the session is stopped on, or null when it is not. */
export function openDialogOf(session: string, signals: DialogSignals, calls: readonly TimedCall[]): OpenDialog | null {
  const question = openQuestionOf(calls, session);
  if (!isStopped(signals, question)) return null;
  const waitingCall: TimedCall | undefined = lastCallOf(calls, signals.permissionAgentId);
  return { question, sinceMs: waitingCall?.status === "running" ? (waitingCall.at ?? null) : null };
}
