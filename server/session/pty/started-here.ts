import type { PtyEntry } from "../types.js";

/** Its program was started for this terminal, for certain, rather than attached to. */
export const isStartedHere = ({ reattached, mayHaveAttached }: Pick<PtyEntry, "reattached" | "mayHaveAttached">): boolean =>
  reattached !== true && mayHaveAttached !== true;
