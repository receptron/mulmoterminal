import type { AttentionStatus } from "../components/attentionStatus";

/** Whether a cell's status change means its turn just ended, which is when the reply's files are read
 *  again. An agent that drives no status never leaves "working", so it is read only on a new session. */
export const turnEnded = (before: AttentionStatus | null, after: AttentionStatus | null): boolean => before === "working" && after !== "working";

/** The status the strip watches: a cell whose answer is in and only background work runs reads as
 *  "working" on the roster, but its reply is final, so for the strip it is idle. */
export function replyStatus(row: { status: AttentionStatus; inBackground: boolean } | undefined): AttentionStatus | null {
  if (row === undefined) return null;
  return row.status === "working" && row.inBackground ? "idle" : row.status;
}
