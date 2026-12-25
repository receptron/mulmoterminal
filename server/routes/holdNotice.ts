// The line that tells one session that another waits for the user: true only while that one does, and it asks for something
// to be done, so it is not typed once the user has answered there.
import { deliverWhenFree, inputHeld, type DeliveryDeps } from "./deliverWhenFree.js";

export interface HoldNoticeDeps extends DeliveryDeps {
  /** Changes with whatever can make the session wait, or no longer wait, for the user. */
  holdMark: (sessionId: string) => string;
}

export interface HoldNotice {
  to: string;
  /** The session that waits for the user. */
  about: string;
  text: string;
  /** Nobody needs to hear of it any more, whatever that session does. */
  over: () => boolean;
  /** Asks anew whether that session still runs. */
  refresh: () => Promise<unknown>;
  /** Whether that can be told now. Until it can, nothing is said of the session. */
  isKnown: () => boolean;
  /** The user answered before it was told: the next hold is news again. */
  answered: () => void;
}

export async function tellOfHold(deps: HoldNoticeDeps, notice: HoldNotice, label: string): Promise<void> {
  const { about, over } = notice;
  let answered = false;
  let markWhenHeld = "";
  /** The last attempt was put off for want of an answer. */
  let wasUnknown = false;
  const ended = async (): Promise<boolean> => {
    if (answered || over()) return true;
    await notice.refresh();
    wasUnknown = !notice.isKnown();
    if (over()) return true;
    markWhenHeld = deps.holdMark(about);
    if (await inputHeld(deps, about)) return false;
    answered = true;
    notice.answered();
    return true;
  };
  const movedSince = (): boolean => {
    wasUnknown ||= !notice.isKnown();
    return wasUnknown || over() || deps.holdMark(about) !== markWhenHeld;
  };
  const isOver = await deliverWhenFree(deps, notice.to, notice.text, { ended, movedSince }, label);
  // Not told for want of an answer: it is still news.
  if (!isOver && wasUnknown) notice.answered();
}
