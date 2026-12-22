// Whether a session is stopped on the user, on what, and since when (#4225). Pure: the caller hands in
// what the hooks, the persisted activity and the tool-call record say.
import { lastCallOf, openQuestionOf, type AskQuestionEvent, type RecordedCall } from "../../../common/askQuestion.js";
import { waitingOnPermission } from "../../routes/issueSessionWatch.js";
import { openPermissionOf, type PermissionAsk } from "../permissionPrompt.js";

export type TimedCall = RecordedCall & { at?: number | undefined };

export interface DialogSignals {
  openQuestions: number;
  /** Undefined until this process hears a hook from the session, as after a restart. */
  newestHookEvent: string | undefined;
  /** The permission request no hook of the agent that made it has outlived. */
  permissionAsk: PermissionAsk | undefined;
  working: boolean;
  /** What the persisted activity says: stopped on a dialog. */
  recordedAsBlocked: boolean;
}

export interface OpenDialog {
  /** Null for a dialog only the terminal can answer. */
  question: AskQuestionEvent | null;
  sinceMs: number | null;
}

// After a restart nothing has been heard. The recorded activity is also the attention mark, which viewing
// the cell clears, so a question the record still has running counts while its turn does.
const stoppedUnheard = (signals: DialogSignals, question: AskQuestionEvent | null): boolean =>
  signals.recordedAsBlocked || (question !== null && signals.working);

// The newest hook can be a background subagent's, posted while another agent's permission prompt waits:
// that prompt is found by its own request instead.
const stoppedHeard = (signals: DialogSignals, newestHookEvent: string, calls: readonly TimedCall[], session: string): boolean =>
  signals.openQuestions > 0 || waitingOnPermission(newestHookEvent) || openPermissionOf(calls, signals.permissionAsk, session) !== null;

/** The dialog the session is stopped on, or null when it is not. */
export function openDialogOf(session: string, signals: DialogSignals, calls: readonly TimedCall[]): OpenDialog | null {
  const question = openQuestionOf(calls, session);
  const { newestHookEvent } = signals;
  const stopped = newestHookEvent === undefined ? stoppedUnheard(signals, question) : stoppedHeard(signals, newestHookEvent, calls, session);
  if (!stopped) return null;
  const waitingCall: TimedCall | undefined = lastCallOf(calls, signals.permissionAsk?.agentId);
  return { question, sinceMs: waitingCall?.status === "running" ? (waitingCall.at ?? null) : null };
}
