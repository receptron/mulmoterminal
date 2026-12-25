# A codex cell waiting for its first conversation passes over a `codex exec` one (#4345)

## Problem

A codex session that has not been prompted yet watches its folder for the first new conversation. #4350 passes over one
that another codex is writing, told by the process that has the file open. That needs `lsof`, so on Windows, and where the
other codex has already ended, the only new conversation was still taken by time. The likely one is of a `codex exec`, which
a review or a script runs in the same folder. Beside the session's own conversation it also made the choice ambiguous, so
the session was tied to none.

## Fix

codex writes in the first line of each conversation how it was started (`source`). A cell runs the interactive codex, so one
that says `exec`, or that codex started for itself (`isResumableThread`), cannot be the session's. `canBeginInTerminal`
decides, and both ways of choosing (by time, by seed) leave those out before they count what is left.

It is a list of what is refused, not of what is allowed: the interactive codex says `cli`, but `vscode` when it goes through
codex's shared background server, and an unknown or missing value is treated as before.

## Not covered

- A session reattached without a known conversation takes the one its processes hold open, whatever `source` says. A
  `codex exec` conversation can be resumed in a cell, so refusing it there would lose the cell its own. One that a
  `codex exec` in another pane of the same session holds open can still be taken there while the cell's codex is idle.
- An interactive codex started outside in the same folder: on Windows, and through the shared background server.
- Antigravity where its hooks do not run, and Muse on Windows or in a version whose log names no process.
