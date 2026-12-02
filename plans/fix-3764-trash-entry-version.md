# fix: a memory Undo recognises its Trash entry by text as well as dev + ino (#3764)

## Problem

`restoreMemory` decided the file at the Trash name was the one the delete put there by `dev` + `ino`
alone. #3496 made that comparison exact (bigint), which fixed Windows. On Linux the pair itself can
repeat: an inode number carries no generation, and a file created right after another was removed
in the same directory can be given the same number. The spec "is gone, and puts nothing back, when
the Trash was emptied and its name taken by another file" then got `restored`, and in the app an
Undo could put an unrelated file back under the memory's name.

Reproduced on Linux (docker `node:24`, overlay on ext4) with a standalone script: remove a file,
create another at the same name, and the second reports the first's `dev` + `ino` in every round.
macOS (APFS) never does. That is why the CI failure appeared only on ubuntu, and only sometimes:
other tests creating files in parallel usually take the freed number first.

## Change

- `server/backends/library/trashed-entry.ts` (new, pure): `isTrashedEntry(recorded, seen, seenVersion)`
  — the identity matches AND the text's version matches the version taken when the file reached the
  Trash.
- `memory-trash.ts`: the undo records `version` (the `expected` version the delete already verified
  on the trashed copy), and `fileBack` reads the entry's version beside its `lstat` and asks
  `isTrashedEntry`.

A different file that happens to have the very same text is accepted: putting it back restores the
same memory, which is what the Undo promised.

## Scope left out

The other `isSameIdentity` callers compare two looks taken a moment apart (an open handle against
its path, two names at once), not an identity remembered across a delete. `tree-ops.ts`'s `holds`
remembers one across a move; it is not part of this issue and is noted in the PR for a follow-up
look.

## Verification

- `test/server/backends/library/trashed-entry.spec.ts`: both directions, including a reused
  `dev` + `ino` with other text. Removing the version comparison turns three of its tests red.
- The real `memory-trash.spec.ts` run on Linux in docker, before and after (command in the PR).
