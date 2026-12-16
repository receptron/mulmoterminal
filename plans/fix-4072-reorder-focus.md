# fix: a cell a sort brings onto the page takes keyboard focus (#4072)

## Problem

A tiled page renders only its own cells, so a cell entering the page mounts, and `attach` in
`src/composables/useTerminalConnections.ts` focuses every terminal it attaches. In a sorted grid, a
status push or a directory priority that arrives late reorders the cells. The one brought onto the
page takes the keyboard, and the next key goes to a terminal the user never chose. Moving the tile
the user is typing in also blurs it, since the DOM move takes focus away.

## Decision

The user chose "a mounting terminal yields to typing elsewhere". The first version applied that
inside `attach`, reading `document.activeElement` at mount time. Review round 1 showed that reading
is not a reliable signal:

- by the time an entrant mounts, Vue has already moved the typing tile, so focus is on the page body;
- the launch panel gives focus back to the terminal it was opened from just before the new terminal
  mounts;
- with several mounts in one patch, the first one to focus vetoed the rest, which broke a restored
  zoom, a collection tab switch, and an agent launch onto a second page.

So the rule moved to where the cause is known: the grid. `useSortReorderFocus` watches what the grid
shows, and when ONLY the sort changed it, it handles that one patch:

- a terminal attaching inside a tile that ENTERED the screen in that patch does not take focus. The
  terminal finds its tile by the nearest `data-uid` ancestor of its host, because a command cell's
  slot key is made at mount and nobody outside it can name it. The set lives in
  `src/composables/sortEntrantFocus.ts`. Entrants accumulate until the patch settles and are cleared
  once, because a flush can run the grid's watcher twice before an entrant mounts: a command cell
  reports a status from its setup, which can reorder the grid again;
- every other attach focuses as on `main`: a cell already on screen that remounts because the user
  started something in its own launch form, a retried terminal, anything outside a tile;
- it takes the focused element before the patch, and after the patch gives focus back to it if it
  is still in the document AND focus fell to the page body. Focus that the same patch moved on
  purpose is left where it went;
- a tile that left the screen gets nothing, so its keys go nowhere rather than to the entrant, and
  the grid's keyboard selection is dropped if the sort took its cell off the screen.

"Only the sort" is a pure decision (`src/components/sortAloneChangedScreen.ts`). The page, the zoomed
cell, the view mode, the sort mode, the collection claim and the stored order of cell ids must all be
unchanged. Each of those is a user action and keeps `main`'s focus behaviour. What a cell runs is
deliberately not compared: a session id the server reports late changes it too, and it is not the
user's. That costs nothing, since a cell already on screen is never held.

Review rounds 2 to 4 each found one more change in the patch that was, or was not, the user's (Run
again, a launch in a cell's own form, a late session id). The rule stopped listing them and states what
it holds instead: entrants only. A user action that also brings a cell onto the screen (an insert, a
page turn) is caught by the fields above.

## Not covered

#4097 tracks two paths that lose the keyboard the same way on `main`:

- a remote cell whose host list is still loading mounts after the patch has settled;
- a memo editor on a moved tile saves and closes on the blur the move causes.

A status change from Run again is treated as the sort's: the cell it brings in does not take focus,
the same as any other entrant.

## Verified

- `test/src/components/sortAloneChangedScreen.spec.ts`: each user action is not "the sort alone", and
  a sort-only change is, including a reorder under a steady zoom.
- `test/src/composables/useSortReorderFocus.spec.ts`: a real Vue patch with focusable tiles. It covers
  each of these cases:
  - the typing tile moved while an entrant mounted;
  - the typing tile evicted, with the selection dropped;
  - a page turn, which still focuses what it mounts;
  - two tiles swapped, whichever of them Vue moves;
  - focus moved on purpose in the same patch, left where it went;
  - a cell on screen started from its own form, which still takes focus when the sort moves it;
  - an entrant held while the same patch carries a late session id for another cell;
  - an entrant held when its own setup reorders the grid again before it mounts;
  - an entrant that focuses when a collection claim changes in the same patch;
  - the entrant set cleared after the patch.
- `test/src/composables/useTerminalConnections.spec.ts`: the real `attach` takes no focus in a tile
  named as an entrant, does in any other tile, and focuses the entrant's tile again after the next tick.
- `test/src/components/GridView.spec.ts`: GridView hands the rule its state, cells on screen, zoom,
  view mode and claim. It checks the registration; the attach itself is covered above.
- Each part of the rule, the composable and the wiring was broken on purpose, and each break turned a
  spec red.
- Not run in a browser: the reorder itself. It needs a sort fact to change while the page is open.
