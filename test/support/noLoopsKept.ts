import type { ReviewLoopRouteDeps } from "../../server/routes/review-loop-routes.js";

/** For review loops that no restart of the server is tried on, with input boxes that are empty. */
export const noLoopsKept: Pick<
  ReviewLoopRouteDeps,
  "textLeft" | "holdMark" | "saveLoops" | "restoreLoops" | "isSettled" | "adoptReviewer" | "savedTurnReader"
> = {
  textLeft: () => false,
  holdMark: () => "",
  saveLoops: () => undefined,
  restoreLoops: async () => [],
  isSettled: async () => true,
  adoptReviewer: () => undefined,
  savedTurnReader: () => async () => ({ prompt: null, reply: null }),
};
