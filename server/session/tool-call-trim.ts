// Which recorded calls the history cap may drop. Pure.

export interface TrimmableCall {
  agentId?: string | undefined;
  status?: string | undefined;
}

// An agent's latest call while it still runs is the one its dialog is read from (lastCallOf), and a
// background subagent can make more calls than the cap while that dialog waits.
const heldIndexes = (calls: readonly TrimmableCall[]): ReadonlySet<number> => {
  const latest = new Map<string | undefined, number>();
  calls.forEach((call, index) => latest.set(call.agentId, index));
  return new Set([...latest.values()].filter((index) => calls[index]?.status === "running"));
};

/** The oldest indexes to drop so at most `limit` remain, skipping every held call. Fewer than the
 *  excess when held calls alone pass the limit: the cap gives way rather than close a dialog. */
export const overflowIndexes = (calls: readonly TrimmableCall[], limit: number): number[] => {
  const excess = calls.length - limit;
  if (excess <= 0) return [];
  const held = heldIndexes(calls);
  return calls
    .map((_, index) => index)
    .filter((index) => !held.has(index))
    .slice(0, excess);
};
