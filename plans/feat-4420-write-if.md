# feat: FileOps.writeIf, so presentSpreadsheet's data.import works (#4420)

## Problem
`data.import` writes a description beside a data file with `FileOps.writeIf` (`gui-chat-protocol` 2.4.0,
optional). `createFileOps` did not have it, so the package refused every import.

## Fix
- `server/backends/files/writeExpectation.ts`: the decisions without the disk. What stands at the path
  (absent, bytes, or something unreadable) against what the caller expects, and the key one file is
  waited for by.
- `server/backends/files/fileOps.ts`: `write`, `unlink` and `writeIf` run one at a time per file, through
  the existing `serializeBy`. `writeIf` reads what is stored, compares, and writes with the same verified
  write as `write`.

## Decisions
- The key is the real path with links followed, letter case and Unicode form folded. A file not made yet
  has no spelling on disk to ask for; folding makes two files wait without need at worst.
- The key is asked again when the turn comes, since a link can change while a call waits.
- A folder or an unreadable file in the way is a conflict, not "absent".
- Readers do not wait: a write is a rename.

## Left out
- Writers that do not use these ops, and other processes: the protocol asks only for the host's own three.
- `manageJingleScript`'s ops (`jinglescriptFiles.ts`) do not offer `writeIf`; its package does not ask for it.
- The reason of a refusal reaching the agent: a change of its own.
