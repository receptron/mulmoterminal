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
- For a cell already here, `slotGoesOn` tells a terminal that is connected or reconnecting, which is left alone, from one
  that ended, was taken over, or was never connected in this page. The latter is opened again in its place (`reopenCell`)
  with a new uid and id, so that nothing of the stopped terminal is left in it. Its custom agent and account stay.

A chat the server has just started is placed as before.

## Left out

- When the grid is full, the session waits without a cell, as before.
- A placed chat's cell can land on a page not on screen when the grid is sorted, as before; it connects when shown.
