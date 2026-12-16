# fix: a cell whose session the server closed while it was off screen (#4086, items 4, 8, 9)

## Problem

The server's cell-close notice (#4083) drops a cell only when the cell has no connection, comes
after every cell on screen, and the grid is in its stored order. These cells are left:

- **4.** A cell that mounted and was then paged away. Its socket still receives the exit frame, but
  no view is attached to act on it (`detach` clears the handlers), and nothing replays it on the
  next attach. Coming back shows a cell whose session has ended.
- **8.** A never-connected cell on a page before the one on screen.
- **9.** Any cell off screen while the grid is sorted.

Cases 8 and 9 come back to the user as the closed session resumed: once the cell is shown, it
mounts and connects, and the server resumes the session from its transcript.

## Rule

When the notice names a session, the grid sorts each local cell holding it into one of three:

- A cell **shown now** is left to its own exit frame, as on `main`.
- A cell that may be **taken now** is dropped, as #4083 does.
- **Every other cell is marked.** A marked cell is dropped as it is next shown, in a `pre`-flush
  watcher on the shown cells. So it is dropped before the grid renders it, and never mounts.

Both drops are the local half of a close (`dropCell`), with no terminate.

- **The marked cell's slot is released when the mark is made.** A slot that was paged away already
  received its exit frame with no view attached. If the session were later placed again, that kept
  slot would show the ended terminal; once released, the cell connects afresh.
- **A drop on show holds the keyboard off the tile that moves up into the gap.** That tile came with
  the drop, not with anything the user did. In an auto-sorted grid, the sort-focus guard counts the
  drop as a user change (it alters the stored ids), so without this hold the tile would take the
  keyboard from the terminal the user is typing in.
- **GridView registers the sort-focus guard before the close notice.** When a sort brings a marked
  cell on screen together with another cell, the guard has to see that sort's entrants before the
  drop rewrites the stored ids. If the drop ran first, the guard would skip that patch, and the other
  entrant would take the keyboard (`test/src/composables/cellCloseNoticeSortFocus.spec.ts`).

A mark lapses in two cases: its cell is gone, or the cell holds a different session. Placing the
session again (`placeChat`) clears its marks, because the session is live again.

## Decisions

- **The exit frame is not replayed on attach.** By then the session may have been resumed in
  another tab. A replayed frame goes through the cell's full close, which posts a terminate, and
  that terminate would end the resumed session. A drop never terminates.
- **Dropped when shown, not when it becomes droppable.** The moment the cell is shown is the moment
  it would start the session again. A removal at that moment reflows only the page the user is
  opening.
- **The unplaced sweep does not clear marks.** A sweep that started before the close can still list
  the session. Clearing the mark then would bring back a cell the close had settled.

## Not covered

A reload after the notice and before the cell is shown loses the mark (marks are not persisted). On
reload such a cell resumes its session when shown, just as it does on `main`. This PR does not make it
worse. Persisting marks would mean the saved layout leaving out cells the live grid still holds.

The same holds when the server's `sessions` update gets ahead of the cell-close notice: the closed
cell's activity is deleted, and an auto sort can move it on screen before the notice marks it. It is
then shown, mounts and resumes, as on `main`. Fixing that means ordering the two publications on the
server.

Items 1–3, 5–7 of #4086: races inside one request's round trip that lose no text. They are left
as they are, under the severity bar the maintainer agreed.

## Tests

- `test/src/components/cellsLeftByClose.spec.ts` covers `markedCellsShown` and `marksStillHeld` in
  both directions.
- `test/src/components/GridView.spec.ts`:
  - cases 8, 4 and 9 are each kept when the notice arrives, then dropped as the cell is shown,
    with no terminate;
  - a marked cell is never rendered;
  - a session placed again keeps its cell;
  - a shown cell is never marked.
