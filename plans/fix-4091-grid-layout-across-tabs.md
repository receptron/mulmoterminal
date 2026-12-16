# fix: two open tabs overwrite each other's grid layout (#4091)

## Problem

Each tab keeps its own copy of the grid state and writes the whole copy to `localStorage` (`grid_v2`)
and the server on every change (`saveGridState`, `src/composables/gridLayoutMirror.ts`). Nothing
listens for the `storage` event, so a tab never learns of a layout another tab saved since. The next
change it makes, automatic (a pub/sub `created` adopting an unplaced session) or the user's own,
writes its stale copy over the newer one, and a cell added only in the other tab is gone on reload.

## Decision (asked and answered)

Option 1 of three: each tab picks up the layout another tab writes, through the `storage` event.
The other two (re-read just before an automatic change; hold background tabs) leave the user's own
edits in a stale tab overwriting the newer layout.

## Design

`src/components/gridLayoutFromOtherTab.ts`, pure: `withOtherTabsCells(current, stored)` where
`stored` is the other tab's write as `parseGridState` reads it.

- **The cells and their order come from `stored`.** A cell matched by its stored `id` keeps this
  tab's `uid`, so its terminal is not remounted (the grid keys cells by `uid`), and keeps the
  object itself when its stored fields are unchanged.
- **What only this tab has stays.** A cell without a session (the launch cell, a command cell, a
  launch in flight) is never stored, so it is kept: after the cell it followed, or at the end when it
  followed none that is still there. The fields a cell carries without storing them (`command`,
  `autoStart`, `launchChoice`) are kept on a matched cell.
- **A stored cell this tab does not have** is added under a new `uid`.
- **A cell with a session that `stored` lacks** was closed in the other tab, and goes. Removing a
  cell from the state unmounts it; only an explicit close kills a session, so nothing is killed.
- **The view stays this tab's own**: `expanded` (null when that cell went), `page` (clamped).
  `sortMode` is a setting and follows `stored`.
- Returns `current` itself when nothing changed, so an equal write does not touch the grid.

What "the stored fields of a cell" are is decided by `parseGridState`, not by a second list: the
current cells are put through it too and compared field for field.

`gridLayoutMirror.ts` gains `onLayoutFromOtherTab(handler)`: a `storage` listener for `grid_v2` that
parses the new value and hands it over. It also makes that layout what this tab would next send to
the server, so a send this tab still had pending does not put its older copy over the other tab's.

`src/composables/useStoredGridLayout.ts` holds the grid's save watcher (moved out of `GridView.vue`
unchanged, and called where it was) and registers the listener. It assigns the merged state and
does NOT save that assignment: the other tab already wrote it, and writing it back would put this
tab's view over the view the active tab just saved. A merge that changed nothing assigns nothing, so
the next real change is still saved.

## Left out

- Two tabs writing within the same moment: the later write wins, as before. The listener closes the
  stale-for-minutes case the issue describes, not a race between simultaneous writes.
- `MAX_TERMINALS` is not re-applied to stored cells plus this tab's unsaved ones.
