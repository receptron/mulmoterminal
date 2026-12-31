# feat: FileOps.writeIf, so presentSpreadsheet's data.import works (#4420)

## Problem
`data.import` writes a description beside a data file with `FileOps.writeIf` (`gui-chat-protocol` 2.4.0,
optional). `createFileOps` did not have it, so the package refused every import.

## Fix
`server/backends/files/fileOps.ts`: `write`, `unlink` and `writeIf` take one queue (the existing
`serializeBy`). `writeIf` looks at what stands at the path, compares, and writes with the same verified
write as `write`.

## Decisions
- One queue for all files and roots, not one per file. The first version keyed a queue by the real path
  with letter case and Unicode form folded; the review found names the disk takes as one file and the
  key did not, and an `unlink` of a link on the way that waited on another key. Which names are one file
  is the disk's to say. The cost is that one slow write holds the ones after it.
- A link in the file's place is not followed. The spreadsheet pairs a data file with its description by
  name, and a link could land one in the other. A linked folder on the way is followed.
- A link, a folder, or a file that may not be read is a conflict, not "absent".
- Readers do not wait.

## Left out
- Writers that do not use these ops, and other processes: the protocol asks only for the host's own three.
- `manageJingleScript`'s ops (`jinglescriptFiles.ts`) do not offer `writeIf`; its package does not ask for it.
- The reason of a refusal reaching the agent: #4422.
