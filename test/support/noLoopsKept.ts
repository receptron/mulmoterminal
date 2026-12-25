import type { ReviewLoopRouteDeps } from "../../server/routes/review-loop-routes.js";

/** For review loops that no restart of the server is tried on, with input boxes that are empty. */
export const noLoopsKept: Pick<
  ReviewLoopRouteDeps,
  | "textLeft"
  | "holdMark"
  | "saveLoops"
  | "restoreLoops"
  | "isSettled"
  | "adoptReviewer"
  | "runsOn"
  | "isOpenedAnew"
  | "lookAgain"
  | "isLeftToUser"
  | "retireReviewer"
  | "dirOf"
  | "savedTurnReader"
> = {
  textLeft: () => false,
  holdMark: () => "",
  saveLoops: () => undefined,
  restoreLoops: async () => [],
  isSettled: async () => true,
  runsOn: () => true,
  isOpenedAnew: () => false,
  lookAgain: async () => true,
  isLeftToUser: async () => false,
  retireReviewer: () => undefined,
  dirOf: () => null,
  adoptReviewer: () => undefined,
  savedTurnReader: () => async () => ({ prompt: null, reply: null }),
};
