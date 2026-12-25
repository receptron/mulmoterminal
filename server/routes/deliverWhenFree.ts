// Typing a line the server composed into a session that is waiting for it — the end of a review round
// (#3409), or what an implementer did (#3413) — once nothing holds that session's input, and not at
// all once the reason to send it is gone, however long a dialog held it back.
import { GivenUpError, InputBlockedError, NotTypedError, mayBeTyped, sanitizeTerminalInput, type SendOptions } from "../backends/remoteHost/terminalInput.js";
import type { AskQuestionEvent } from "../../common/askQuestion.js";

// A dialog open in the session, text left in its input box, or the user's own pane in front of the agent's, holds the line back; it is offered again until then.
export const DELIVERY_RETRY_MS = 5000;
export const DELIVERY_ATTEMPTS = 120;

const NOTHING_TYPED = [InputBlockedError, NotTypedError, GivenUpError];

/** What says a session's input is held by a dialog, so a line typed now would land in it. */
export interface InputHoldDeps {
  openQuestion: (sessionId: string) => Promise<AskQuestionEvent | null>;
  /** The agent reported a dialog it is still waiting on. An Enter would answer it. */
  permissionPending: (sessionId: string) => boolean | Promise<boolean>;
}

/** A question dialog or a permission prompt holds the session's input. Asked by every sender that
 *  types into a session on its own, before the paste and again before the Enter. */
export async function inputHeld(deps: InputHoldDeps, session: string): Promise<boolean> {
  return (await deps.permissionPending(session)) || (await deps.openQuestion(session)) !== null;
}

export interface DeliveryDeps extends InputHoldDeps {
  /** Text the host typed there may still be in the input box: this line would go out together with it. */
  textLeft: (sessionId: string) => boolean;
  /** Resolves once the Enter has gone out; rejects with InputBlockedError when `blocked` says no. */
  send: (sessionId: string, text: string, options: SendOptions) => Promise<unknown>;
  sleep: (ms: number) => Promise<void>;
  /** It runs in tmux with no terminal of this server attached, as after a restart of the server. */
  runsUnopened: (sessionId: string) => boolean;
}

/** Why a line is still worth typing. */
export interface DeliveryReason {
  /** It is gone for good: the line is not offered again. Asked before each attempt and before what may block the session is. */
  ended: () => boolean | Promise<boolean>;
  /** Asked last, right before the paste, since asking what blocks the session takes time: true puts this attempt off. */
  movedSince: () => boolean;
}

/** For a reason that can be asked at any moment. */
export const until = (gone: () => boolean): DeliveryReason => ({ ended: gone, movedSince: gone });

/** Nothing can be typed into a session that runs with no terminal here until somebody opens it, however long that takes: it uses up no
 *  attempt. */
async function untilOpen({ runsUnopened, sleep }: DeliveryDeps, session: string, { ended }: DeliveryReason): Promise<void> {
  while (runsUnopened(session) && !(await ended())) await sleep(DELIVERY_RETRY_MS);
}

/** Text left in the box ends by itself (left-in-box.ts), so waiting for that uses up no attempt; the user's own sends that fail
 *  one after the other could still go on for ever. */
export const LEFT_TEXT_ATTEMPTS = 120;

/** A `text` that depends on how things are is asked for at each attempt. `label` names the sender in the log when what holds the line back outlasts every attempt. False only then: nothing of it was typed,
 *  and it is still to be told. */
export async function deliverWhenFree(
  deps: DeliveryDeps,
  session: string,
  text: string | (() => string),
  reason: DeliveryReason,
  label: string,
): Promise<boolean> {
  let waitedForText = 0;
  for (let attempt = 1; attempt <= DELIVERY_ATTEMPTS + waitedForText; attempt += 1) {
    await untilOpen(deps, session, reason);
    if (await reason.ended()) return true;
    // Asked before the paste and again before the Enter. By then the line is in the box, so a reason that has gone since no longer stops it.
    let typed = false;
    const blocked = async (): Promise<boolean> => {
      if (!typed && (await reason.ended())) return true;
      // Counted here, where it is what stops the attempt: text can be left by a send this one waited for in the queue.
      if (!typed && deps.textLeft(session)) {
        waitedForText = Math.min(waitedForText + 1, LEFT_TEXT_ATTEMPTS);
        return true;
      }
      typed = true;
      return inputHeld(deps, session);
    };
    try {
      await deps.send(session, sanitizeTerminalInput(typeof text === "string" ? text : text()), { blocked, isGivenUp: reason.movedSince });
      return true;
    } catch (err) {
      // After the paste the text is already in the input box, where the user can see and submit it.
      if (mayBeTyped(err) || !NOTHING_TYPED.some((kind) => err instanceof kind)) return true;
      await deps.sleep(DELIVERY_RETRY_MS);
    }
  }
  console.error(
    `[${label}] session ${session} took no line: a dialog, text left in its input box, or another pane than the agent's, was in front all the time.`,
  );
  return false;
}
