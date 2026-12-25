import type { ReviewLoop } from "./reviewLoop.js";

const endedUnasked = new WeakSet<ReviewLoop>();

/** Nobody asked for the review to end, nor is its pull request over: its reviewer is closed only when nothing of the user's is beside it,
 *  also one that is still being started and is closed as it starts. */
export const noteEndedUnasked = (loop: ReviewLoop): void => {
  endedUnasked.add(loop);
};

export const isEndedUnasked = (loop: ReviewLoop): boolean => endedUnasked.has(loop);
