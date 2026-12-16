# fix: asking for Files again retries a move a failed save refused (#4075)

## Problem

The Files pane moves to a new cell, or to a cell's new directory or host, through the re-root watch
in `TerminalGrid.vue`. That watch saves the open buffer first and stays put when the save fails.
After that, a Files request on the cell the pane should be on (path menu, header mark, shortcut,
palette, an agent's `showInPane`) only relabelled the pane as that cell's (`paneUid`), and its
directory stayed the old one. No input of the watch had changed, so the move never ran again.

## Change

- `paneTrails(uid)`: the files pane is rooted on another cell, or on this cell's old directory or host.
- `watchMovesFilesTo(uid)`: Files is open, `uid` is the pane's target, and the pane trails. In that
  case the watch makes the move and saves on the way, so:
  - `setRightPane` leaves `paneUid` alone and asks the watch to run again (`rerootRetry`), but only
    when no run is in flight. A run still saving makes the move itself, and a second one would
    supersede it.
  - `openPaneFor` and `toggleRightPane` do not save first, which would race the watch's own save
    with a second write.
- The watch takes the target's host as an input, and the no-op check compares it.
- `untilPaneRootedOn(uid)` captures the directory and host at the request and resolves only when no
  run is left saving, not on any run's end. A waiter cannot be woken by an older run, or accept a
  directory the cell moved to afterwards.
- `openPaneFor` returns whether it went ahead. `showClickedPathBeside` and `showInFilesPane` stop when
  it did not, and otherwise wait for the pane to be rooted on the cell.

## Not here

- Whether a refused move should move the pane anyway: it should not, and it still does not.
- A Files press on a cell whose own stack already shows Files is still the toggle that closes it.

## Verified

`test/src/components/gridRefusedReroot.spec.ts` and two cases in `paneCommands.spec.ts`; run them
with `TerminalGrid.vue` from `origin/main` to see which fail there. The PR lists the breaks that
each turned a test red.
