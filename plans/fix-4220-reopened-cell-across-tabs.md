# fix: a cell opened again in one tab is lost when another tab saves (#4220)

## Problem

Two tabs show one layout. Tab B closes session S and opens it again, in a new cell. Tab A still has the old cell for S.

1. `planWrite` matches cells by session and prefers its own, so A's next save puts the old id, directory and set-aside
   mark back. When A's old cell then leaves, S leaves the stored layout with it.
2. `saveCellChange` stored one cell without updating `latest`, which is what the server is sent when the browser's copy
   cannot be read by then.

## Why not the cell's id

Taking "another id" for "opened again" was tried in #4103 and in #4218, and removed both times. An id also changes when
nobody opened anything: a layout from before cells had ids gets new ones at every read, two tabs can each adopt one
session, and a save gives a carried cell a new id when its own is taken. Each case needed one more exception.

## Decision: one rule, by when the session was opened

A cell carries `openedAt`, set when something done in a tab gives it its session: the user opens or restores it, or its
own terminal starts one. It is stored with the cell. Of two cells for one session, **the one opened later is the one
stored** (`src/components/cellOpening.ts`). A cell the app placed by itself, or one stored before this, counts as opened
at no time, and two of those are not told apart: this tab's is written, as before.

- `planWrite` remembers the opening of each session this tab shows or has closed (`openings` in `SaveMemory`). A stored
  cell with a later one replaces this tab's in what is written, whole, in this tab's place for it. It is carried when
  this tab's cell has gone. This tab's own grid is not changed: showing the cell would take the session from the other tab.
- `changeStoredCell` (what the server says of one cell) asks the same rule instead of comparing ids.
- `saveCellChange` sets `latest` to what it stored.

What follows from it: closing the older cell leaves the one the other tab opened.

## Tests

- `gridLayoutTwoTabs.spec.ts` runs generated orders of open, close, a close the server told of, change and reload in two
  tabs, for layouts stored with and without ids, and checks the stored layout after every step.
- `gridLayoutToWrite.spec.ts` has the issue's order, a refused save in between, and ids a save gave.
- Existing specs in which another tab reopened a session now give that cell an `openedAt`; they told it by its id.

## Left out

- A cell opened again by a tab still running the previous build has no `openedAt` until it is opened again.
- Two tabs saving in the same moment: the later write wins, as before.
- A change to the older cell in the tab that has it (its place aside) is not stored.
- `openedAt` is the machine's clock. If it is set back between two openings, the earlier one is kept.
