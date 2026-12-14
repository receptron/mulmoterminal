import type { AttentionStatus } from "../components/attentionStatus";

/** Whether a cell's status change means its turn just ended, which is when the reply's files are read
 *  again. An agent that drives no status never leaves "working", so it is read only on a new session. */
export const turnEnded = (before: AttentionStatus | null, after: AttentionStatus | null): boolean => before === "working" && after !== "working";
