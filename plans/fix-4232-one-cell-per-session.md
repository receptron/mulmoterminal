# A session resumed again goes to the cell it has (#4232)

## Problem

Resuming a session that has a cell in the same grid could add a second cell for it. The two take the session from each
other: the server ends the older connection, and that cell looks alive but is dead.

The launch forms offer the session because they ask whether the server has somebody attached. A cell on a page not shown
since the load has not connected yet, and one whose terminal has stopped is not connected any more.

## Change

- `withCell` (`chatPlacement.ts`) decides where a cell is placed, for the launch panel, the command palette and the
  Library, and `withRestoredCell` for a restored layout. All pass through `placeCell`. When a cell has the same session on
  the same host, that cell is shown and none is added. The same id on another host is another session.
- The cell shown is left as it is when the server has given it its session. Any other is opened again in its place
  (`reopenInPlace`), as Start on an issue does, and gets the keyboard: every terminal of the page takes it as it mounts.
- A cell being removed with its worktree is not shown, since mounting it would connect it again. Nothing is placed, and
  the launch panel stays open.
- The launch panel drops an empty cell the grid still has, which can move the placed one to the page before, so its page
  is shown after that.
- A restored cell is not the user opening its session, so there the cell is only shown.
- The full-grid check comes after: a session that has a cell needs no room.
- The launch form inside an empty cell resumes in that cell, without `placeCell`. It hands over a session another cell has.

## Left out

- The rows keep saying "resume": pressing one brings the session back, in the cell it has.
- An agent other than Claude names its conversations by another id than the one its terminal runs under. The row carries
  the running id only while it runs, so a stopped one of those is not recognised as the cell's.
- The empty cell whose form was used stays.
- Cells a stored layout already has twice stay, and opening a document in office mode can still place a second cell when
  another one took the conversation while it asked the server. Both were so before.
- A remote cell on the page turned to shows its terminal once the list of hosts has answered, which is asked for when the
  first remote cell of the page load appears. It then takes the keyboard from the terminal gone to. Every jump and page
  turn does that, so the hold belongs there.
