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
page then drops the cell. One on an earlier page, whose going would move the shown tiles, stays and asks again when it is
shown, so what is true by then decides.

A cell in which the user has just opened the session names that opening instead (`opening=<uuid>`), so a closed
conversation can be opened again, whichever way.

- **Opening is what is marked.** The page marks a cell the user opens a session in (`opened`), which starts its slot
  off; the slot keeps the opening until the server's `session` frame. Everything else goes on with a session: a reload, a reconnect, a sort, a restored layout, a cell the page
  places by itself. A
  way of placing a cell that is added later is on the safe side without knowing about this.
- **No times.** An earlier version compared how long the cell had held the session with when it was closed. Every delay
  between the two, and every clock that is set, made that comparison wrong. Whether the user asked is known exactly.
- **Remembered as the close is decided**, not when it is announced: a cell sorted on screen in between has to find it.
- **An opening is spent once.** A retry of it carries the same name. The server keeps the last close there was when it
  first heard of an opening, so a close after that wins over the retry, and one before it does not.
- **Asked twice.** Once before anything is prepared, and once more just before a terminal is started, for a close that
  came while the connection was being prepared. That one holds for an opened cell too: the close is newer.
- **An opening takes an earlier close back as the browser is told of the session**, which is still before its tools are
  read, and not at the start. The page takes its opening for done once it has the session, so a connection lost between
  the two comes back going on with it. Telling the browser later was tried instead: a page turned or a tile placed in the
  longer wait then lost the cell. Nothing is taken back when the connection is already gone.
- **A close belongs to the one session id.** When another session is started for the one asked for, only the new one's
  close is taken back, so another page's cell on the old one does not start it again.
- **A session told of in place of another goes with it until it starts.** The page asks for the new id from then on, and
  can do so before the first connection is ready, or after leaving it. So the two are tied as the page is told, and a
  close of the old one closes the new one in the same turn and in the same way. Starting or closing the new one unties
  them, and so does a restart of the server: the tie is about a start that restart ended. A close that came
  before the page was told is answered there, and the page never hears of the new id.
- **A running session outranks a remembered close**, and registering a terminal under the id forgets the close, whoever
  started it again.
- **The close notice is left as it was.** It comes by another connection than the terminal's own frames, and the page does
  not try to tell which of the two came last. An earlier version did, by numbering the closes, and each review found
  another order it got wrong.
- **What the server says of a cell changes that cell of the stored layout alone** (`useGridSaves.ts`, `storedCellChange.ts`): its going, or a
  new session answered off screen. A save of the tab's whole grid would put its old copy over a session another tab has
  opened since. Another tab's cell for the same session stays (known by its id at first; since #4220 by when it was opened, see
  `plans/fix-4220-reopened-cell-across-tabs.md`). The stored text itself is edited: what the
  reader makes of it leaves out a cell still waiting for its session and any past the cap, and writing that back would lose
  them. The rules for saving a
  whole layout are unchanged.
- **A slot answered while no view was there tells the grid.** A Relaunch of a shell gets a new id, and a cell that kept
  the old one would come back asking for the closed session.
- **An older page** says neither, and gets what it got before: its session is started again, whenever it was closed.

## What is remembered, and for how long

- **A close the server was asked for** is written to `closed-sessions.log` in the MulmoTerminal home, so it holds across a
  server restart. The last whole line for an id wins; opening the session again writes one too. Each line ends in a whole
  word, so a line cut short by a crash says nothing. Once the log could not be read or a line could not be written, every
  session that starts writes a line, since a close it does not know of may be in the log. A session opened while the log is
  still being read writes one only when the log turns out to have its close.
- **A session that ended by itself** is kept in memory only. A machine that shuts down can end every agent cleanly at
  once, and those cells have to come back afterwards.

## Not covered

- Another server on the same home sees a close only after it restarts.
- A session that ended by itself is resumed again when the server restarted in between.
- After a reload the cell is on screen until the server's answer arrives, and is then dropped.
- Terminating a cell (its close button, a restart of the cell) is remembered nowhere: that page drops or restarts it itself.
- Choosing a conversation whose left-over cell is still in the grid shows that cell, and it is dropped; the lists that
  hide or refuse a conversation the grid holds do so until then. A marked cell already behaves this way.
- A page reloaded between opening a closed conversation and the server's first answer drops that cell.
- An opening counts from when the server first hears of it. One that cannot connect yet, such as a cell of a remote host
  that is not known yet, starts a session closed in between.
- The openings are in the server's memory, one short entry for each until the server stops. After a restart, a retry of an
  opening that was never answered starts the session again.
- When the answer to an opening is lost and had named another id than the one asked for, and that one is closed before
  the retry, the retry starts again. The server cannot tell which session the page never heard of.
- Two tabs on one layout, and a close notice that crosses an opening of the same session, behave as they did before.

## Where

- `common/closedSession.ts`: the names both sides use. `server/session/closed-session-rules.ts`: the log's lines, without
  I/O. `server/session/closed-sessions.ts`: the memory and the log. `server/routes/ws-closed-session.ts`: the check in
  front of every endpoint that can resume, and the one `settledEntry` makes just before the start.
- `opened` on a grid cell (`gridTabs.ts`), set by the places that open a session for the user (`GridView.vue` `placeCell`,
  `officeCell.ts` `placeEnlarged`) and not read back after a reload. Once the cell has a terminal, its slot
  (`useTerminalConnections.ts`, `slotOpening.ts`) holds the opening until the server's `session` frame.
- `slotAnnouncements.ts` tells the grid which slot was answered `closed`, or with a session no view heard; `useCellCloseNotice.ts` drops the cell without a
  terminate, and keeps the keyboard where it is.
