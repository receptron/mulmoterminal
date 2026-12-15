# fix: a cell that never connected misses its session being closed (#4073)

## Problem

Only the exit frame on a cell's own socket tells it to close. A cell that never connected during
this page load has no socket. Two cases:
- a cell on a tiled page that has not been shown since a reload;
- a `reveal: false` worker (#4066).

Such a cell stays and counts toward the cell limit. When it is finally shown, it connects and the
server resumes the session from its transcript.

## Change

The server also announces `{ sessionId }` on its own pub/sub channel, `cell-close`
(`common/cellCloseChannel.ts`). Each grid drops every local cell that shows that session **and has
no connection** (`src/composables/useCellCloseNotice.ts`, `src/components/cellsLeftByClose.ts`). A
connected cell is left to its own exit frame, exactly as on `main`.

The server announces from two places:

- **The close route** (`POST /api/session/:id/close`, and the review and issue cleanup that share
  `endTmuxSession`). The response does not wait for the confirmation. Nothing is announced when the
  route's own post-kill check still finds the tmux session. Otherwise it asks
  `tmuxHeldSessionIdsAsync`:
  - tmux answered without the id: announced;
  - tmux still holds the id: not announced, even for a direct pty, since a tmux survivor can share
    its id;
  - tmux could not answer: announced only for a live entry that was a direct pty before the reap,
    since the reap ended it.
- **`reportPtyExit`**, when an agent's own ending closes its cell. This excludes a requested close,
  whose route speaks for it, and a shell, whose finished launcher keeps its result and its Relaunch.
  It also excludes a direct pty killed by a signal: node-pty reports its code as 0, so it would read as
  a clean end.

Both rules are pure, in `server/session/cell-close-rules.ts`. `server/session/cell-close-announce.ts`
holds the listener, and `server/index.ts` installs the production one through
`publishCellClosesOn`.

## Decisions

- **Only unconnected cells.** Review rounds 1 to 4 tried to let the push act on connected cells too,
  pairing it with their exit frame. Each round found new orderings in which a late push took a
  reopened cell, or in which one signal used up the other. A cell with no connection has no frame to
  pair with, so nothing is left to dedupe.
- **Dropped without a terminate.** The cell is removed through the local half of a close
  (`dropCell`). The session is already over, and a terminate could reap whatever resumed the id since.
- **A channel of its own, not a field on the `sessions` row.** Every consumer of `sessions` reads a
  row as attention state.
- **Remote host cells are left alone.** Their session ids belong to another server.

## Not covered (tracked in #4086)

- A connected cell that has no handler for its frame: one that mounted and was then paged away.
- A placement that lands after the push: an unplaced sweep or a spawn answer still in flight.
- A push delayed past the user resuming the same session, when that cell lands on a page not shown
  (the issue-start path places by manual index).
- A close while no page is open, or while its pub/sub socket is down. The push is not replayed.
- The exit-frame path's own cases.

## Tests

- `test/server/session/cell-close-rules.spec.ts`: both rules, in both directions, including a direct
  pty whose id tmux still holds.
- `test/server/infra/process/tmux-routes.spec.ts`: when the route announces and when it stays silent.
  - It announces when tmux answers without the session, and for a direct pty when tmux cannot answer,
    using what the entry was before the reap.
  - It stays silent when its own post-kill check still finds the session, whatever the list later says.
  - It stays silent when tmux still holds the session (a direct pty included), cannot answer for a
    tmux session, or throws.
  - It stays silent for terminate and for a rejected request.
- `test/server/routes/tmux-route-wiring.spec.ts`: the production dependencies, including the async
  probe and how a direct pty is detected for each entry shape.
- `test/server/session/pty/pty-exit.spec.ts`: an agent's own end is announced. A crash, a missing
  record, a shell, a requested close and a direct pty killed by a signal are not.
- `test/server/session/cell-close-announce.spec.ts`: the listener, the production wiring, and that
  `server/index.ts` installs it.
- `test/src/components/cellsLeftByClose.spec.ts`: which cells a push takes.
- `test/src/components/GridView.spec.ts`, under "the server's cell-close push":
  - an unconnected cell is dropped with no terminate, including one on an off-screen page;
  - a connected cell is left alone;
  - the focus hold is cleared;
  - malformed pushes are ignored.
