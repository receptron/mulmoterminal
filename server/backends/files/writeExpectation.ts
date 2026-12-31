// The decisions of `FileOps.writeIf`, apart from the disk: which spellings are one file, and
// whether what is stored is what the caller expects.
import { createHash } from "node:crypto";
import type { WriteExpectation } from "gui-chat-protocol";

/** What stands at a path: nothing, a file's bytes, or something that could not be read as one. */
export type StoredFile = { kind: "absent" } | { kind: "bytes"; bytes: Uint8Array } | { kind: "unreadable" };

export const sha256Hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** The key operations on one file wait for each other by. A file not made yet has no spelling of its
 *  own on disk, so letter case and Unicode form are folded: on a disk that tells them apart, two files
 *  then only wait without need. */
export const fileLockKey = (realAbs: string): string => `file:${realAbs.normalize("NFC").toLowerCase()}`;

export function meetsExpectation(stored: StoredFile, expect: WriteExpectation): boolean {
  if (expect === "absent") return stored.kind === "absent";
  return stored.kind === "bytes" && sha256Hex(stored.bytes) === expect.sha256;
}
