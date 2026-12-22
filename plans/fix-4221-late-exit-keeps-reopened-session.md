# A late exit does not end a session opened again (#4221)

## Problem

Tab A shows a session whose agent ends. The server ends the session, tells A, and is done. Before A acts on it, tab B
opens the conversation again. A then closes its cell through the close button's own path, which asks the server to end the
session: once by the terminal's socket, once over HTTP. Both name the session by its id, so what ends is B's new run.

A hears late when its messages wait: a page the browser has suspended, a slow connection.

## Change

A cell that closes because it was told its session ended lets go of its terminal and asks for nothing
(`TerminalCell.vue` `onTerminalExit`). `teardown` is split: ending the session, which the close button and the worktree
dialog go on doing, and clearing the cell, which both share. The slot is released before the cell reports its close, since
the grid ends the session of a cell whose slot is still live (`GridView.vue` `onClose`).

## Why nothing is lost

`reportPtyExit` sends `ended` when it is about to reap the session in the same turn, or when a close route has reaped it.
The reap clears what is kept for the session. The mark that keeps a grid from adopting it is not the reap's: `reportPtyExit`
sets it for an exit that closes its cell, and the close route sets it for a requested one. The request A made found nothing
left to do.

One case differs. When a close route could not end tmux, the cell is told to go all the same (item 1 of #4086), and A's
request was one more try. The route has tried by then and reports the failure to whoever asked.

## Left out

- A cell that stays after its session ended (a crash, a worktree) still ends the session by id when the user closes it, and
  so does one another tab has taken the session from. That is a press of the close button, whose meaning is not changed.
- The server does not tell one run of a session from the next in `/terminate`, so a page from before this change still ends
  the new one.
