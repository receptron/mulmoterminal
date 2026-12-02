# #3741 part 4: the Apps list from the command palette and a shortcut

The Canvas's Apps list (#3750) was reachable only from the Canvas header. This adds a keymap action,
`apps-open`, which the command palette lists as every keymap action, and which a `keymap` binding or a
`run: "action"` header button can name.

## What ships

- `apps-open` in `KEYMAP_ACTIONS` and `CELL_ACTIONS`, labelled in all five languages, documented in
  the keys and header skills. Not on a remote cell (the route is this server's own).
- The grid opens the cell's Canvas (`openCanvasFor`), then raises a request
  (`src/composables/canvasAppsRequest.ts`). The Canvas takes it once, whether it was already showing
  or was mounted by that step; a request it cannot honour is taken and dropped, so it does not open
  later on a Canvas nobody asked about.
- `isGridCellShortcut` includes it, so the palette and the keyboard reach the grid's
  `runCellAction` the way a header button does.

## Found by driving the real page

- **The Apps button was hidden on a cell whose agent has no drawing tools** (`no-canvas-mcp`), which
  is exactly the cell this exists for. It is now hidden only with no session or on a remote cell.
- **Such a Canvas then hid the card the app drew**, because the grid's "not enabled" flag is a
  cache. The Canvas emits `appOpened` and the grid re-asks the store (`adoptStoredCard`), the path
  a seeded card already takes.
