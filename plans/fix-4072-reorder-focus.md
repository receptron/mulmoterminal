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

- nothing that attaches before the patch settles takes focus. This is a flag in
  `useTerminalConnections`, not a hold per slot, because a command cell's slot key is made at mount
  and nobody outside it can name it;
- it takes the focused element before the patch, and after the patch gives focus back to it if it
  is still in the document AND focus fell to the page body. Focus that the same patch moved on
  purpose (a retried terminal focuses itself) is left where it went;
- a tile that left the screen gets nothing, so its keys go nowhere rather than to the entrant, and
  the grid's keyboard selection is dropped if the sort took its cell off the screen.

"Only the sort" is a pure decision (`src/components/sortAloneChangedScreen.ts`). The page, the zoomed
cell, the view mode, the sort mode, the collection claim and the stored order of the cells must all
be unchanged; the stored order is compared as each cell's id AND what it runs. Each of those is a user
action (a page turn, a zoom, a view switch, picking a sort, a collection tab, inserting or removing a
cell, a manual move, starting a shell, launcher or script from a cell's own launch form, which keeps
the cell's id), and keeps `main`'s focus behaviour. A
zoom that stays on the same cell is not a user action, so a reorder under it gets focus back.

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
  - a cell started from its own form, which may still take focus when the sort moves it;
  - the flag cleared after the patch.
- `test/src/composables/useTerminalConnections.spec.ts`: the real `attach` takes no focus while the
  flag is set, and focuses again after the next tick.
- `test/src/components/GridView.spec.ts`: GridView hands the rule its state, cells on screen, zoom,
  view mode and claim. It checks the registration; the attach itself is covered above.
- Each part of the rule, the composable and the wiring was broken on purpose, and each break turned a
  spec red.
- Not run in a browser: the reorder itself. It needs a sort fact to change while the page is open.
