// Finding turn boundaries in a byte range of a rollout of any size. A rollout has no upper size, and
// one string holds about 512 MB, so a range is never asked for whole.
//
// A chunk can end inside a multi-byte character, which then decodes to replacement characters. That
// changes text inside a record and nothing read here: newlines, JSON syntax and event names are ASCII.

import { takeCompleteLines, timedTurnBoundaries, type TimedTurnBoundary } from "../../agents/codex/codex-activity.js";

export const ROLLOUT_CHUNK_BYTES = 4 * 1024 * 1024;

/** The rollout's bytes in [from, to), or null when it does not hold all of them. */
export type ReadSlice = (from: number, to: number) => Promise<string | null>;

/** Runs one scan with every read of it on the SAME open file, so a rollout replaced meanwhile is never read as half of each. */
export type ReadRollout = <T>(scan: (readSlice: ReadSlice) => Promise<T>) => Promise<T>;

/** Every boundary in the range, oldest first, and the record it ends inside of. Null when a read was. */
export async function boundariesIn(
  readSlice: ReadSlice,
  range: { from: number; to: number },
  carried: string,
  chunkBytes = ROLLOUT_CHUNK_BYTES,
): Promise<{ boundaries: TimedTurnBoundary[]; pending: string } | null> {
  const boundaries: TimedTurnBoundary[] = [];
  // Joined only at a newline: re-joining per chunk would copy a long record once for each of them.
  let unfinished = [carried];
  for (let from = range.from; from < range.to; from += chunkBytes) {
    const slice = await readSlice(from, Math.min(range.to, from + chunkBytes));
    if (slice === null) return null;
    unfinished.push(slice);
    if (!slice.includes("\n")) continue;
    const { lines, pending } = takeCompleteLines("", unfinished.join(""));
    boundaries.push(...timedTurnBoundaries(lines));
    unfinished = [pending];
  }
  return { boundaries, pending: unfinished.join("") };
}

/** The last boundary before `offset`, and the record `offset` falls inside of. Null when a read was.
 *  Read backwards until one is found, with no limit: a turn can be longer than any window picked for it. */
export async function lastBoundaryBefore(
  readSlice: ReadSlice,
  offset: number,
  chunkBytes = ROLLOUT_CHUNK_BYTES,
): Promise<{ last: TimedTurnBoundary | undefined; pending: string } | null> {
  const found = await scanBack(readSlice, offset, chunkBytes);
  // Read backwards in several chunks, a file that got shorter still holds all that is left to read: only its end tells.
  const isStillWhole = offset <= chunkBytes || (await readSlice(offset - 1, offset)) !== null;
  return isStillWhole ? found : null;
}

async function scanBack(readSlice: ReadSlice, offset: number, chunkBytes: number): Promise<{ last: TimedTurnBoundary | undefined; pending: string } | null> {
  let pending: string | undefined;
  // What was read of a line whose start is still to come, in file order.
  let beheaded: string[] = [];
  for (let to = offset; to > 0; to -= chunkBytes) {
    const from = Math.max(0, to - chunkBytes);
    const slice = await readSlice(from, to);
    if (slice === null) return null;
    beheaded.unshift(slice);
    if (from > 0 && !slice.includes("\n")) continue;
    const lines = beheaded.join("").split("\n");
    beheaded = from > 0 ? lines.splice(0, 1) : [];
    pending ??= lines.pop() ?? "";
    const last = timedTurnBoundaries(lines.filter((line) => line.trim())).at(-1);
    if (last) return { last, pending };
  }
  return { last: undefined, pending: pending ?? "" };
}
