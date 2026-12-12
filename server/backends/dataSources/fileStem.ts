// The part of a saved file's name taken from a source's id. A long id (many Bank of Japan series)
// is cut and given a digest of the whole id, so the name stays within a file system's limit and
// two ids that share the kept prefix still get different files.
import { createHash } from "node:crypto";

export const MAX_STEM_CHARS = 120;
const DIGEST_CHARS = 12;

export function fileStem(id: string): string {
  const safe = id.replace(/[^A-Za-z0-9@_-]/g, "_");
  if (safe.length <= MAX_STEM_CHARS) return safe;
  const digest = createHash("sha256").update(id).digest("hex").slice(0, DIGEST_CHARS);
  return [safe.slice(0, MAX_STEM_CHARS - DIGEST_CHARS - 1), digest].join("-");
}
