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

The server remembers when it closed a session. A cell says how long it has held the session it asks for. When the
session is not running and was closed while the cell held it, the server answers `closed` and starts nothing. The page
then drops the cell, as it does for a marked one.

A session the user opens again is given to a cell after the close, so it resumes as before, whichever way it was opened.

- **How long, not since when.** Browser and server clocks need not agree, and a phone or a remote host is another machine.
- **Remembered as the close is decided**, not when it is announced: a cell sorted on screen in between has to find it.
- **A running session outranks a remembered close**, and registering a terminal under the id forgets the close, whoever
  started it again.
- **No `heldMs`, no check.** An older page resumes as it always did. A cell saved before this change has no time and
  counts as held since long ago, so a close that is remembered applies to it.

## What is remembered, and for how long

- **A close the server was asked for** is written to `closed-sessions.log` in the MulmoTerminal home, so it holds across a
  server restart. The last line for an id wins; reopening writes one too.
- **A session that ended by itself** is kept in memory only. A machine that shuts down can end every agent cleanly at
  once, and those cells have to come back afterwards.

## Not covered

- Another server on the same home sees a close only after it restarts.
- A session that ended by itself is resumed again when the server restarted in between.
- After a reload the cell is on screen until the server's answer arrives, and is then dropped.
- Terminating a cell (its close button, a restart of the cell) is remembered nowhere: that page drops or restarts it itself.
- Choosing a conversation whose left-over cell is still in the grid shows that cell, and it is dropped. Choosing it again
  opens it. A marked cell already behaves this way.

## Where

- `common/heldSession.ts`: the names both sides use. `server/session/closed-session-rules.ts`: the comparison and the log's
  lines, without I/O. `server/session/closed-sessions.ts`: the memory and the log. `server/routes/ws-closed-session.ts`:
  the check in front of every endpoint that can resume.
- `heldSince` on a grid cell (`gridTabs.ts`), stamped when the cell is given a session and saved with it.
- `closedSlots.ts` tells the grid which slot was answered `closed`; `useCellCloseNotice.ts` drops the cell without a
  terminate and keeps the keyboard where it is.
