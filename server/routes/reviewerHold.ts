// Tells a review's author that its reviewer is held on the user (#3409), while the reply is waited for.
import { deliverWhenFree, inputHeld, type DeliveryDeps } from "./deliverWhenFree.js";
import { reviewerHeldMessage, type ReviewLoop } from "./reviewLoop.js";
import { messageOf } from "../errors.js";

/** The reply reader, which also tells the author the first time it finds the reviewer held on the
 *  user. The notice is not awaited: a slow delivery must not stall the reply it is waiting for. */
export function noticingHold<Turn>(deps: DeliveryDeps, loop: ReviewLoop, readTurn: () => Promise<Turn>, ended: () => boolean): () => Promise<Turn> {
  const round = loop.rounds.length;
  let told = false;
  const tellAuthor = (): Promise<void> => {
    told = true;
    let answered = false;
    // Answered before the author could be told: there is nothing to tell, and the next hold is news again.
    const stale = async (): Promise<boolean> => {
      if (answered || ended() || !loop.running || loop.rounds.length !== round) return true;
      if (await inputHeld(deps, loop.reviewer)) return false;
      answered = true;
      told = false;
      return true;
    };
    return deliverWhenFree(deps, loop.author, reviewerHeldMessage(loop), stale, "requestReview");
  };
  return async () => {
    if (!told && (await inputHeld(deps, loop.reviewer))) {
      tellAuthor().catch((err: unknown) => console.error(`[requestReview] could not tell ${loop.author} its reviewer is held: ${messageOf(err)}`));
    }
    return readTurn();
  };
}
