// A revision for a file too large to read and hash (#4059): its modification time, size and file
// identity. The pane puts it on a preview's URL so a rewritten video or page is fetched again, and
// compares it on each check. Prefixed so it can never equal a content hash and be mistaken for one.
import type { BigIntStats } from "node:fs";

export const STAT_REVISION_PREFIX = "s:";

type StatFields = Pick<BigIntStats, "mtimeNs" | "size" | "ino">;

/** mtime + size + file identity as one comparable value. The identity is what catches an atomic
 *  rename of a same-size file landing in the same timestamp tick; nanoseconds, not milliseconds,
 *  separate two same-size in-place writes. */
export const statStamp = ({ mtimeNs, size, ino }: StatFields): string => `${mtimeNs}:${size}:${ino}`;

export const statRevision = (stat: StatFields): string => `${STAT_REVISION_PREFIX}${statStamp(stat)}`;
