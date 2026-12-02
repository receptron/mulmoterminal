# refactor: drop the guard that kept the next cell number off a held connection (#3672, stage 3 of 3)

## Why

Stages 1 and 2 gave each cell an id stored with the grid and filed its terminal connection under
`cell-<id>`. The guards the issue lists existed because the key used to be the cell's position.

## What goes, and what stays

- **Goes: `freeCellNumbers` / `pastTakenUids` / `UidTaken`.** They moved the grid's next cell number
  past any number a connection was still filed under. With keys by id the grid asks whether the
  cell numbered `nextUid` has a live slot, and no cell ever holds `nextUid`: a generated run of
  60,000 states of placing, closing and reading the grid back found none, and that property is now
  a test in `gridTabs.spec.ts`. So the guard could never move anything; removing it changes nothing.
  The `taken` parameter goes from `enterOffice`, `newOfficeChat`, `openOfficeChat`,
  `bindOfficeGrid` and `useOfficeCell`, with the two specs that pinned the guard.
- **Stays: the reconnect on a session mismatch in `attach`.** It is not only a collision guard: the
  single view files every session under one key (`single`), and a grid cell's key outlives the
  session it started with. Its comment now says so instead of describing positional keys.
- **Stays: terminating the slot when a cell closes (GridView `onClose`).** Without it a cell closed
  by the shortcut or a launcher cell's close leaves its PTY attached forever, never reaped. Its
  comment drops the collision half.

The issue asked for all three to go; two are kept for the reasons above.
