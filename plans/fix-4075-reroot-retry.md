# fix: asking for Files again retries a move a failed save refused (#4075)

## Problem

The Files pane moves to a new cell (or a cell's new directory) through the re-root watch in
`TerminalGrid.vue`, which saves the open buffer first and stays put when the save fails. After that,
every Files entrance on the cell the pane should be on (the path menu, the header mark from #4065,
the shortcut, the palette, an agent's `showInPane`) went through `setRightPane`, which relabelled the
pane as that cell's (`paneUid`) while its directory stayed the old one. No input of the watch had
changed, so the move never ran again: the pane stayed on the old directory under the new cell's name.

## Change

- `paneTrails(uid)`: the files pane is rooted on another cell, or on this cell's old directory.
- `setRightPane`: when the files pane stays the pane, the request is for the cell the pane should be
  on, and the pane trails, it leaves `paneUid` alone and asks the watch to run again
  (`rerootRetry`, a new input). The watch then saves, files the old cell's tree under the old cell,
  and sets the new cell, host, directory and tree together, as any move does.
- The retry is asked only when no move is in flight (`rerootEnded === rerootRun`): a move still
  saving makes the move itself, and starting another would end the first early and release whatever
  was waiting on it (a click beside a tile) before the pane got there.
- `openPaneFor` returns whether it went ahead. `showInFilesPane` (an agent's file) waits for the pane
  to be rooted on the cell (`untilPaneRootedOn`) instead of one tick, so a move that has to save first
  still shows the file, once, and a refused one shows nothing.

## Not here

- Whether a refused move should move the pane anyway: it should not, and it still does not.
- A Files press on a cell whose own stack already shows Files is still the toggle that closes it.

## Verified

`test/src/components/gridRefusedReroot.spec.ts` and two cases in `paneCommands.spec.ts`. Five of the
new cases fail on `origin/main`. Mutations, each red: retrying while a move is in flight; moving
`paneUid` before the retry; not waiting in `showInFilesPane`; letting an older run mark the move
ended.
