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
- with several mounts in one patch, the first one to focus now vetoed the rest, which broke a
  restored zoom, a collection tab switch, and an agent launch onto a second page.

So the rule moved to where the cause is known: the grid. `attach` is unchanged from `main`. The
grid takes a snapshot of its screen (`useSortReorderFocus`), and when ONLY the sort changed what the
tiled page shows, it handles that one patch:

- it holds focus for each cell that enters, with the same one-time hold #4046 uses;
- it takes the focused element before the patch and gives focus back to it afterwards, if it is
  still in the document;
- a tile that left the screen gets nothing, so its keys go nowhere rather than to the entrant;
- holds it set and no attach consumed (a cell showing its launch form) are cleared after the patch;
  a hold set by someone else (#4046) is left alone.

"Only the sort" is a pure decision (`src/components/sortReorderEntrants.ts`). The page, the zoom,
the sort mode, the collection claim and the stored order of the cells must all be unchanged. Each of
those changes is a user action (a page turn, a zoom, picking a sort, a collection tab, a launch, a
close, a manual move), and keeps `main`'s focus behaviour.

## Not covered

- Zoomed modes render every cell, so a reorder mounts nothing there.
- A reorder in the same patch as a user action is treated as the user action.

## Verified

- `test/src/components/sortReorderEntrants.spec.ts`: each user action answers null, a sort-only
  change names its entrants, and a reorder within the screen answers an empty list.
- `test/src/composables/useSortReorderFocus.spec.ts`: a real Vue patch with focusable tiles. It
  covers each of these cases:
  - the typing tile moved while an entrant mounted;
  - the typing tile evicted;
  - a page turn, which still focuses what it mounts;
  - two tiles swapped, whichever of them Vue moves;
  - the hold cleared when no attach consumed it;
  - a foreign hold kept.
- Each part of the rule and the composable was broken on purpose, and each break turned a spec red.
- Not run in a browser: the reorder itself. It needs a sort fact to change while the page is open.
