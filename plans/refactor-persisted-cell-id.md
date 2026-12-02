# refactor: every grid cell gets an id made once and stored with the grid (#3672, stage 1 of 3)

## Why

A terminal connection is filed under `cell-<uid>`, and `uid` is a position that `parseGridState`
renumbers on every read. #3672 moves the key to an id that is the cell's own. The work is split:

1. **This change.** Every cell gets an `id`, made once, stored with the grid, validated on read.
   Nothing reads it yet: connections are still filed under `cell-<uid>`, and the grid behaves as
   before.
2. Slot keys move from `cell-<uid>` to the cell's id.
3. The three guards that exist only because the key is positional are removed with their specs.

## Change

- `Cell.id: string`, required. `NewCell` (`Omit<Cell, "uid" | "id">`) is a cell before the grid
  places it; `insertCellAfter` assigns the number and the id together, as does the entry cell of an
  empty grid.
- `src/components/cellIds.ts` (pure): `newCellId` (`crypto.randomUUID`, which every cell's
  `Terminal.vue` already relies on), `isUuid` (moved here from `gridTabs.ts`), and `storedCellIds`:
  a stored id is kept when it is a UUID no earlier cell holds, else replaced.
- `parseGridState` keeps the stored ids; `migrateLegacy` makes new ones. The grid is saved whole as
  JSON, so the browser copy and the server's opaque copy both carry the id with no other change.
- The layout offered back from the server's copy drops the stored id along with the number: the
  cell is placed again and gets a new one.

## Tests

- `test/src/components/cellIds.spec.ts`: kept, missing, non-UUID and repeated ids, and an id made
  for an earlier cell that a later one holds.
- `test/src/components/gridTabs.spec.ts`: an id survives a read that renumbers; replacements; a
  placed cell's id is new; migrated cells and the entry cell get ids.
- Existing fixtures gained `id: "test-cell-<uid>"`; two assertions on a newly placed cell match its
  id with `expect.any(String)`.
- Real app: a Shell cell's id and session are the same in `grid_v2` before and after a reload.
