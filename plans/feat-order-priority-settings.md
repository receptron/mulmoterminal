# feat: a "Sort order" Settings section for orderPriority (#3635)

## Goal

See the launcher's directories in the order the launcher shows them, with each one's
`orderPriority`, and reorder them without breaking the blocks the user groups ranks into
(10..170 in one, 2000..2020 in another, with hand-inserted values like 65).

## Rules (pure, `src/components/settings/orderPriorityMoves.ts`)

- **Block** = `Math.floor(rank / 1000)`. Unset directories form their own group after every block.
- **Up / down** stays inside a block and swaps the two rows' values, so exactly two files change and
  the set of values — gaps included — is untouched. At a block's edge the button is disabled.
- **Tied values** cannot be swapped into a new order. The moved row takes the free integer next to
  the tie (or the neighbour takes the one on the other side), only when that integer is unused, in
  the same block, and does not jump a third tied row. Otherwise the move is not offered.
- **Move to block** puts the row at the end of the chosen block: its last rank + 10, or the highest
  free integer above the last when +10 would leave the block, or `block * 1000` for an empty block.
  The same rule gives an unset row a rank ("Add").
- Every function returns the list of `{ path, priority }` writes; an empty list means "not possible".

## Where a value is written

Into whichever file already holds the key. A key held by neither goes to `.mulmoterminal.local.json`
(a sort order is a per-machine preference). The existing form keeps its own rule (new keys to the
shared file), so the PUT route gains an optional `newKeysTo: "local"` that only this section sends.

## UI

- New tab `dirOrder` in the Projects group.
- The list is the launcher's own: its reachable presets minus the workspace chip it pins first
  (`rankedLaunchPaths`), not every saved directory.
- Live values come from `useDirFieldState`, which the server's dir-config invalidation already
  refreshes, so the launcher and the grid follow a save with no extra wiring. Every control stays
  disabled until each directory has been read successfully, and again while one is being re-read
  after any write (a directory not read yet looks exactly like an unranked one), and a save's own answer is shown until the shared read catches up, so a
  click in between does not compute from the old ranks.
- Numeric editing stays in the existing expandable form.

## Not in scope

- A configurable block width.
- The worktree "parent + 1" rule.
- An atomic multi-file write: a swap is two PUTs. When the second is refused, the first is written
  back to its old rank and the failure is reported.
