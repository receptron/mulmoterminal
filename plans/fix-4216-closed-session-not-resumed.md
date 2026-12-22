# fix: a cell does not resume a session the server closed under it (#4216)

## Problem

A cell whose session the server closed while the cell was off screen resumes the conversation when it is next shown,
in two cases #4083, #4107 and #4114 left open:

1. **The page is reloaded first.** The mark that says "drop this cell before showing it" is held in the page's memory.
2. **An automatic sort shows the cell ahead of the notice.** The `sessions` update goes out before the close notice, so
   the cell connects before any mark exists.

Each earlier fix added a case to the page. The page is the wrong place to know: it misses notices, and there is always
one more way to miss one. The server closed the session, and every resume passes through it.

## Rule

The server remembers which sessions it closed. A cell that goes on with a session it already had says so
(`continues=1`). When that session was closed and is not running, the server answers `closed` and starts nothing. The
page then drops the cell, as it does for a marked one.

A cell in which the user has just opened the session names that opening instead (`opening=<uuid>`), so a closed
conversation can be opened again, whichever way.

- **Opening is what is marked.** The page marks a cell the user opens a session in (`opened`), until the server has
  answered. Everything else goes on with a session: a reload, a reconnect, a sort, a restored layout, a cell the page
  places by itself. A
  way of placing a cell that is added later is on the safe side without knowing about this.
- **No times.** An earlier version compared how long the cell had held the session with when it was closed. Every delay
  between the two, and every clock that is set, made that comparison wrong. Whether the user asked is known exactly.
- **Remembered as the close is decided**, not when it is announced: a cell sorted on screen in between has to find it.
- **An opening is spent once.** A retry of it carries the same name. The server keeps the last close there was when it
  first heard of an opening, so a close after that wins over the retry, and one before it does not.
- **Asked twice.** Once before anything is prepared, and once more just before a terminal is started, for a close that
  came while the connection was being prepared. That one holds for an opened cell too: the close is newer.
- **The browser is told of the session just before the start**, after the last check. Told sooner, a page could close a
  session whose terminal is not there yet, or take its opening for done when the connection drops before the start.
- **A running session outranks a remembered close**, and registering a terminal under the id forgets the close, whoever
  started it again.
- **The notice is checked as well**, since it comes by another connection and can be late. The server counts its closes.
  The notice carries the count of its close, and the `session` frame that of the last one there was, both with the
  server that counted. A slot ignores the notice of a close its session was opened after. One that arrives while its
  opening is not answered is kept, and the answer settles it.
- **A cell another tab opened the session in stays in the layout**, whatever becomes of this tab's. A tab remembers the
  id its own cell for each session had at its last save; another id in storage is another tab's cell, and every save of
  this tab keeps it.
- **A slot answered with another session while no view was there** stays on that one when the view comes back asking for
  the first. A Relaunch of a shell gets a new id, and the cell learns it only through a view.
- **An older page** says neither, and a session closed before it connects is resumed. One closed while the connection is
  being prepared is not.

## What is remembered, and for how long

- **A close the server was asked for** is written to `closed-sessions.log` in the MulmoTerminal home, so it holds across a
  server restart. The last whole line for an id wins; opening the session again writes one too. Each line ends in a whole
  word, so a line cut short by a crash says nothing.
- **A session that ended by itself** is kept in memory only. A machine that shuts down can end every agent cleanly at
  once, and those cells have to come back afterwards.

## Not covered

- Another server on the same home sees a close only after it restarts.
- A session that ended by itself is resumed again when the server restarted in between.
- After a reload the cell is on screen until the server's answer arrives, and is then dropped.
- Terminating a cell (its close button, a restart of the cell) is remembered nowhere: that page drops or restarts it itself.
- Choosing a conversation whose left-over cell is still in the grid shows that cell, and it is dropped. Choosing it again
  opens it. A marked cell already behaves this way.
- A page reloaded between opening a closed conversation and the server's first answer drops that cell.
- An opening counts from when the server first hears of it. One that cannot connect yet, such as a cell of a remote host
  that is not known yet, starts a session closed in between.
- The counts and the openings are in the server's memory, one short entry for each opening until the server stops. After a restart, a retry of an opening that was never answered
  starts the session again.

## Where

- `common/closedSession.ts`: the names both sides use. `common/closeMark.ts`: a close as both sides compare it. `server/session/closed-session-rules.ts`: the log's lines, without
  I/O. `server/session/closed-sessions.ts`: the memory and the log. `server/routes/ws-closed-session.ts`: the check in
  front of every endpoint that can resume, and the one `settledEntry` makes just before the start.
- `opened` on a grid cell (`gridTabs.ts`), set by the places that open a session for the user (`GridView.vue` `placeCell`,
  `officeCell.ts` `placeEnlarged`) and not read back after a reload. Once the cell has a terminal, its slot
  (`useTerminalConnections.ts`) holds the opening until the server's `session` frame; what that and a
  close mean for the slot is in `slotOpening.ts`.
- `gridLayoutToWrite.ts`: which tab's cell a save keeps.
- `closedSlots.ts` tells the grid which slot was answered `closed`; `useCellCloseNotice.ts` drops the cell without a
  terminate, at once or as it is next shown, and keeps the keyboard where it is.
