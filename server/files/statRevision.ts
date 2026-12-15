// A revision for a file too large to read and hash (#4059): its modification time, size and file
// identity. The pane puts it on a preview's URL so a rewritten video or page is fetched again, and
// compares it on each check. Prefixed so it can never equal a content hash and be mistaken for one.
import type { BigIntStats } from "node:fs";

export const STAT_REVISION_PREFIX = "s:";

export const statRevision = ({ mtimeNs, size, ino }: Pick<BigIntStats, "mtimeNs" | "size" | "ino">): string =>
  `${STAT_REVISION_PREFIX}${mtimeNs}:${size}:${ino}`;
