# fix: a file the pane leaves for one that does not open keeps its state (#4085, items 1 and 2)

## Problem

Opening another file in the files pane saves the one on screen first, then reads the new one. Two
things were undone before the new file landed, so a read that failed or was called off left the old
file on screen without them:

1. When the save only banked the buffer (a 409 conflict, or a failed write with a backup that
   landed), `flush` cleared `dirty` and the conflict. The file stayed on screen looking saved, and
   the next external-change check could replace what was typed.
2. `loadFile` cleared the conflict banner, the directory-config report, the Preview mode and the
   Preview's scroll position before sending the read.

## Change

- `mayLeaveCurrent` saves with `forRead`, which already exists for `editsKept`: a buffer that was only
  banked stays unsaved until the next file lands, and every adopt clears it then.
- `leaveBehind` clears the conflict, the directory-config report and (for a different file) the
  Preview mode and place. It runs only once the read has passed every check and is about to be
  adopted.
- The error line is still cleared when the read starts: it describes the previous attempt.

Keeping the banner and the unsaved state up while the read is out needs more guards:

- Two counters, for the two phases of a load. `askSeq` counts every open or close asked for, the
  file already on screen included; `navSeq` counts opens of a different file and closes.
  - While the file being left is still saving, ANY later ask supersedes the departure (`askSeq`), as on
    `main`: choosing the open file again keeps it, and an explicit click on it wins.
  - Once the read is sent, it gives way only to a different file or a close (`navSeq`). Startup
    replays and restores ask for the file on screen and must not cancel a newer choice. The F12 item
    in #4085 (reselecting does not cancel a read already sent) is therefore left as on `main`.
- Reload discards the buffer only while the banner it was pressed on is still the one shown over the
  same buffer: through the backup (same path, conflict, `reqId`, `navSeq` and edit count), and through
  its own read (same path and conflict), so an Overwrite pressed meanwhile wins. Text typed during that
  read is kept by the read's own unsaved-edits check. A read that fails under the same banner is still
  reported.
- The external-change check records a missed check for an outstanding read before the conflict
  guard, so a change announced while a Reload's read is out is checked for once it lands.
- Closing a tab saves with `forRead` too, so a close overtaken by a newer choice leaves the buffer
  unsaved; a close that commits clears it as before.

## Not here

The other items in #4085 (an overtaken `showFront` dropping a tab, tree rename and delete bypassing
the tab close, the double save in
`openPaneFor`) are separate changes.

## Verified

The block "a file left for one that does not open" in `test/src/composables/useOpenFile.spec.ts`, the
block "a file left while the next one is still being read" in `test/src/composables/openFileWhileReading.spec.ts`,
and the Reload and called-off cases in `openFileLiveChannel.spec.ts`. Run them with `useOpenFile.ts`
from `origin/main` to see which fail there.
