# A hook that arrives after its session was closed (#4396)

## Problem

An agent's hook is posted by a process of its own. One sent before the session is closed can reach `/api/hook` after it.
The route accepts ids with no terminal on purpose, because a session a restart left in tmux posts before anything attaches
to it. So the late hook made the closed session's record again and could send a push.

The same happens inside the route: the header hooks read the transcript, and the session can be closed meanwhile.

## Decision

`server/session/just-ended.ts` keeps, in memory and for a short while, the ids whose agent was ended.

- Noted by `reap` when the agent was ended or tmux no longer holds it, and by `endTmuxSession` for a session with no
  terminal here. Not noted when tmux could not say it ended: that agent may work on, and its hooks count.
- Taken back by `registerPty`, which every opening goes through.
- Asked by the hook route before anything else, and once more after the header hooks.

A late `PostToolUse` still closes its tool call and tells of the file it wrote: both are true whoever is left.

### Why not `isSessionClosed`

`closed-sessions.ts` answers whether a cell should come back. The cell's own close button, the grace timer and a credential
move all reap without writing there.

### Why for a while only

The same id may go on outside this server, in the user's own terminal, and post here through a machine-global hook file.

## Not covered

A session restarted under the same id takes the note back, so a hook of the process before it still counts.
