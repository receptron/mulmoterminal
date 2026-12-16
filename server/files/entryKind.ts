import fs from "node:fs";
import { isRecord } from "../../common/isRecord.js";
import type { EntryKind } from "./ambiguousSpelling.js";

// ENAMETOOLONG: a folded candidate longer than a name may be cannot be on the disk.
const ABSENT_CODES = new Set(["ENOENT", "ENOTDIR", "ENAMETOOLONG"]);

const isAbsence = (e: unknown): boolean => isRecord(e) && typeof e.code === "string" && ABSENT_CODES.has(e.code);

/** What is at `abs`, following a link. */
export function entryKind(abs: string): EntryKind {
  try {
    return fs.statSync(abs).isDirectory() ? "dir" : "file";
  } catch (e) {
    return isAbsence(e) ? linkKind(abs) : "unknown";
  }
}

/** A link that leads nowhere is still an entry by that name. */
function linkKind(abs: string): EntryKind {
  try {
    return fs.lstatSync(abs).isSymbolicLink() ? "file" : null;
  } catch (e) {
    return isAbsence(e) ? null : "unknown";
  }
}
