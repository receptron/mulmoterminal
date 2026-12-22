// Whether a session is stopped on the user, on what, and since when (#4225). Pure: the caller hands in
// what the hooks, the last process's record and the tool-call record say.
import { lastCallOf, openQuestionOf, type AskQuestionEvent, type RecordedCall } from "../../../common/askQuestion.js";
import { waitingOnPermission } from "../../routes/issueSessionWatch.js";
import type { PermissionStanding } from "../answerQuestionOnHost.js";

export type TimedCall = RecordedCall & { at?: number | undefined };

export interface DialogSignals {
  questionOpen: boolean;
  permission: PermissionStanding;
  /** The subagent that made the newest permission request, if one did. */
  permissionAgentId: string | undefined;
  /** Undefined until an attached session posts a hook to this process. */
  newestHookEvent: string | undefined;
  /** What the last host process left open and nothing heard since has ended. */
  leftOpen: { turn: boolean; dialog: boolean };
  /** What the activity record says: stopped on a dialog. */
  recordedAsBlocked: boolean;
}

export interface OpenDialog {
  /** Null for a dialog only the terminal can answer. */
  question: AskQuestionEvent | null;
  sinceMs: number | null;
}

// An agent with no record of its request (codex), or a request its record does not match, is known by its
// newest hook alone; a session not attached here has only its activity.
const reportedByHook = ({ newestHookEvent, recordedAsBlocked }: DialogSignals): boolean =>
  newestHookEvent === undefined ? recordedAsBlocked : waitingOnPermission(newestHookEvent);

/** Stopped only on one of these grounds, each with its own end. Anything else is not stopped. */
const isStopped = (signals: DialogSignals, question: AskQuestionEvent | null): boolean =>
  signals.questionOpen ||
  signals.permission === "open" ||
  signals.leftOpen.dialog ||
  (signals.leftOpen.turn && question !== null) ||
  (signals.permission === "unknown" && reportedByHook(signals));

/** The dialog the session is stopped on, or null when it is not. */
export function openDialogOf(session: string, signals: DialogSignals, calls: readonly TimedCall[]): OpenDialog | null {
  const question = openQuestionOf(calls, session);
  if (!isStopped(signals, question)) return null;
  const waitingCall: TimedCall | undefined = lastCallOf(calls, signals.permissionAgentId);
  return { question, sinceMs: waitingCall?.status === "running" ? (waitingCall.at ?? null) : null };
}
