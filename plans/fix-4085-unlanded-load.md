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

## Not here

The other items in #4085 (an overtaken `showFront` dropping a tab, tree rename and delete bypassing
the tab close, reselecting the open file not cancelling a pending read, the double save in
`openPaneFor`) are separate changes.

## Verified

`test/src/composables/useOpenFile.spec.ts`, block "a file left for one that does not open". Run it
with `useOpenFile.ts` from `origin/main` to see which fail there.
