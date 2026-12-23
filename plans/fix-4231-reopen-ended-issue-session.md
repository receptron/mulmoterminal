# Start on an issue whose session has ended brings the conversation back (#4231)

## Problem

Start on an issue whose worktree already has a session answers with that session (`resumed`). When it is no longer
running, the cell did not bring it back: a new session started in the default directory, or the cell was told the session
is closed and went. A cell already here whose terminal had stopped stayed stopped.

## Change

- `useIssueStart.ts` passes the worktree the server names on as `resumedIn`, in place of the flag `resumed`. A terminal
  that runs reports its own directory; one that ended has none, and Claude's transcript is looked for under the directory
  the cell sends.
- The new cell counts as opened by the user (`openedByUser`), as one resumed from the launch form does. That is what lets
  it start a session the server remembers as closed. It is only right together with the directory: without it, the cell
  would start a new session elsewhere.
- A cell already here whose terminal the server has given its session is left alone. Any other (it ended, was taken over,
  is connecting, or was never connected in this page) is opened again in its place (`reopenCell`) with a new uid and id, so that nothing
  of the old terminal is left in it. Its agent, custom agent and account stay. One that reconnects by itself would go on
  with the session, which the server refuses once it is closed.
- A cell removing its worktree has ended its terminal too, and still waits for the answer. It says so
  (`worktreeRemovals.ts`) and is left alone.
- The page with the reopened cell is shown, since a cell connects by being mounted. The grid is ordered with the cell in
  it: a sort by status reads that of the cells it holds.
- While a cell is enlarged, the reopened one takes its place, as a new cell does. The board starts an issue behind itself
  (`behind`), so there no terminal that comes on screen with that change takes the keyboard, and a
  selection on the page before is dropped. That holds for a new session too.

Apart from that, a chat the server has just started is placed as before.

## Left out

- The server finds an ended conversation of Claude only, by its transcript; of the other agents it finds one that still runs.
- When the grid is full, the session gets no cell, as before. Nothing tries again: Start has to be pressed once there is room.
- A sort by directory priority reads the priority of a directory new to the grid from the server, and can move the cell to
  another page after that, as for a cell started from the launch form.
- A close from elsewhere within the one request Start makes does not stop the reopening: the user has asked for it.
- What comes on screen later under the board, or a chat there that asks for something, can still take the keyboard, as
  before. Holding it for as long as the board covers the grid is a rule about the board, whatever is started.
