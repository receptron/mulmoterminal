// Tells a review's author that its reviewer is held on the user (#3409), while the reply is waited for.
import { inputHeld } from "./deliverWhenFree.js";
import { tellOfHold, type HoldNotice, type HoldNoticeDeps } from "./holdNotice.js";
import { reviewerHeldMessage, type ReviewLoop } from "./reviewLoop.js";
import { messageOf } from "../errors.js";

/** The reply reader, which also tells the author the first time it finds the reviewer held on the
 *  user. The notice is not awaited: a slow delivery must not stall the reply it is waiting for. */
export function noticingHold<Turn>(
  deps: HoldNoticeDeps,
  loop: ReviewLoop,
  readTurn: () => Promise<Turn>,
  ended: () => boolean,
  liveness: Pick<HoldNotice, "refresh" | "isKnown">,
): () => Promise<Turn> {
  const { launches } = loop;
  let told = false;
  const over = (): boolean => ended() || !loop.running || loop.launches !== launches;
  const answered = (): void => {
    told = false;
  };
  const tellAuthor = (): Promise<void> => {
    told = true;
    return tellOfHold(deps, { to: loop.author, about: loop.reviewer, text: reviewerHeldMessage(loop), over, ...liveness, answered }, "requestReview");
  };
  return async () => {
    if (!told && (await inputHeld(deps, loop.reviewer))) {
      tellAuthor().catch((err: unknown) => console.error(`[requestReview] could not tell ${loop.author} its reviewer is held: ${messageOf(err)}`));
    }
    return readTurn();
  };
}
