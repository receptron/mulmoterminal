# fix #3888: give back an enlargement made only for a pane

## Problem

From the tiled grid, three paths enlarge a cell so a right pane has room:

- `TerminalGrid.openCanvasFor` (the unread-canvas chip, GridView's drawn-result reveal, apps-open)
- `useRevealOnPaneCommand` (an agent's `showInPane` / `requestCheck`)

Nothing undid that enlargement. Closing the pane left the cell enlarged in the cockpit roster, so the
terminal kept a width it never had before the pane came.

## Rule

`src/components/paneEnlargement.ts`, pure:

- `keptPaneEnlargement(mark, expandedUid)` — the mark survives only while the enlarged cell is the
  marked one. Any change of zoom (to another cell, or a collapse) drops it for good, so a zoom the user
  moved is theirs even if it comes back to the same cell.
- `givesBackEnlargement({ enlargedForPane, expandedUid, paneShown, checkShown })` — give it back only
  when the marked cell is still the enlarged one and neither a pane nor a checklist is on it.

## Wiring

- `TerminalGrid.enlargeForPane(uid)` marks and emits `toggle-expand`. After `nextTick` the mark is
  re-checked against `expandedUid`, so a toggle the parent did not apply (off the terminals route)
  leaves no mark behind.
- A watcher on `expandedUid` applies `keptPaneEnlargement`.
- `setRightPane(null, …)` and `closeExpandedCheck` (the checklist put away or sent) call `giveBackEnlargement`, which emits
  `toggle-expand` on the enlarged cell when the rule says so.
- `openCanvasFor` enlarges through `enlargeForPane`; GridView hands `enlargeForPane` (through the grid
  ref) to `useRevealOnPaneCommand`.

## Not changed

- `openPaneFor` on the tiled grid does not enlarge (it uses `tiledPaneUid`), so nothing to give back.
- An enlargement the user made before the pane opened is never marked.

## Verification

- Unit: `test/src/components/paneEnlargement.spec.ts`.
- Grid: `test/src/components/TerminalGrid.paneEnlargement.spec.ts` (Canvas, Tools under Canvas,
  checklist, user zoom, unapplied toggle), and the GridView wiring in `gridCanvasAutoExpand.spec.ts`.
- Each wiring line removed in turn fails at least one of those specs.
- Real server: open and close the Canvas from the tiled grid; the terminal returns to its original
  width and tmux column count.
