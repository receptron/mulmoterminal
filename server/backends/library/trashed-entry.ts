// Whether the Trash entry a delete made is still the one at its name when Undo comes. dev + ino alone
// cannot say: a Linux inode number carries no generation, so a file created there after the entry was
// removed can report the same pair (#3764). The text's version, taken when the file reached the Trash,
// is compared too; a different file with the very same text puts back the same memory.
import { isSameIdentity, type FileIdentity } from "../../files/fileIdentity.js";

export interface TrashedEntry extends FileIdentity {
  version: string;
}

export const isTrashedEntry = (recorded: TrashedEntry, seen: FileIdentity | null, seenVersion: string | null): boolean =>
  seen !== null && seenVersion === recorded.version && isSameIdentity(seen, recorded);
