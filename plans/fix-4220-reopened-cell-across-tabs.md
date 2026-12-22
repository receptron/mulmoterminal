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
- `changeStoredCell` (what the server says of one cell) changes the stored cell of the same session and the same opening,
  whatever its id. Its own id is preferred, and is enough when the stored opening is older.
  A stored cell this tab has had as another cell of the session (`cellsHad`) is never taken for it.
  A session the server names off screen is stored even when the cell's last one is gone from storage or another tab's. When
  another tab has a stored cell for that session, the one opened later is kept.
- A session closed in another tab and opened again here is not one closed elsewhere: its later opening is stored.
- An issue's session reopened from the issue list gets a cell opened now, though it comes by the way a spawned chat does. A
  cell this tab already has for it is left as it is: nothing opens the session in it.
- Restore opens the cell as the server's copy has it then, not as it was offered.
- `saveCellChange` sets `latest` to what it stored.

What follows from it: closing the older cell leaves the one the other tab opened.

## Tests

- `gridLayoutTwoTabs.spec.ts` runs generated orders of open, close, a close the server told of, change and reload in two
  tabs, for layouts stored with and without ids, and checks the stored layout after every step.
- `gridLayoutToWrite.spec.ts` has the issue's order, a refused save in between, and ids a save gave.
- Existing specs in which another tab reopened a session now give that cell an `openedAt`; they told it by its id. The
  ones that only differ by id are two cells no opening tells apart.

## Left out

- While a tab still runs the previous build: a cell it opens again has no `openedAt`, so another tab's save or late close
  can take it, and its save of the whole grid drops the `openedAt` of every cell.
- One tab can still be given two cells for one session (a resume form lists one whose cell is on a page not shown since
  the load). A save writes both unless another tab opened the session later.
  A change of one is told from the other by when it was opened, then by id. Two that neither tells apart (both without an
  `openedAt`, one under an id this tab has not had) can be mistaken for each other.
- A session resumed inside a cell counts as opened when the server answers, not when it was chosen. Two tabs opening one
  session within that wait keep the one answered last.
  When one of the two is an issue's cell that the server then refuses, the other's running session can be missing from the
  stored layout until it is opened again.
- Reopening an issue's session that is not running, as before this change. One that was closed is answered as closed and its
  cell goes. Marking the cell `opened` is not enough: the worktree's path is lost on the way, so a new session would start
  in the default directory. A cell this tab already has for it, with a terminal that has stopped, stays stopped.
- A cell opened on a page not shown, whose session is closed from elsewhere before it first connects, starts the session
  again when the page is shown.
- Two tabs saving in the same moment: the later write wins, as before.
- A change to the older cell in the tab that has it (its place aside) is not stored.
- `openedAt` is the machine's clock. If it is set back between two openings, the earlier one is kept.
