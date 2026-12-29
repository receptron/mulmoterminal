# A hook that arrives after its session was closed (#4396)

## Problem

An agent's hook is posted by a process of its own. One sent before the session is closed can reach `/api/hook` after it.
The route accepts ids with no terminal on purpose, because a session a restart left in tmux posts before anything attaches
to it. So the late hook made the closed session's record again and could send a push.

The same happens inside the route: the header hooks read the transcript, and the session can be closed meanwhile.

## Decision

`server/session/just-ended.ts` keeps, in memory and for a short while, the ids whose agent was ended.

- Noted by `reap` when the agent was ended or tmux no longer holds it, and by `endOrphan` for a session with no terminal
  here. The connection that ends an unanswering psmux server notes it too, for the cell may leave before it reopens. Not noted when tmux could not say it ended: that agent may work on, and its hooks count.
- Taken back by `registerPty`, which every opening on this server goes through.
- Asked by the hook route before anything else, and again after each wait that comes before a live effect.

A late hook does what it always does, less what would be shown: no mark, no push, no published row, and no tool
call that starts, which would read as running for good. The rest is not a courtesy, because something waits for it:

- `SessionStart`: which conversation the session is in. Its next start resumes by that.
- `Stop` / `StopFailure`: a turn on record as running is over (written silently: a published row would bring the closed
  session back). `Stop` also reports to the completion hook and to a pending translation, each of which acts once.
- The idle nudge: tasks on record as running are over.
- An Antigravity hook of a session that lost its terminal: which conversation the session is in. One that `reap` closed has
  given that up already.
- `PostToolUse`: its tool call is closed, and the file it wrote is told of.

### Why not `isSessionClosed`

`closed-sessions.ts` answers whether a cell should come back. The cell's own close button, the grace timer and a credential
move all reap without writing there.

### Why for a while only

The same id may go on outside this server, in the user's own terminal, and post here through a machine-global hook file.

## Not covered

- A session restarted under the same id takes the note back, so a hook of the process before it still counts.
- A Cursor or Copilot session closed here and resumed in the user's own terminal at once: its hooks carry the same id and
  are missed until the note expires.
- A push for a turn that ended before the close is still sent.
- A session closed in the middle of a turn keeps `working` on its record when no `Stop` follows, as before.
- What ending a session with no terminal here leaves behind when no hook follows: its completion hook, a title being made,
  its phone row. `reap` does this work only for one that has a terminal.
