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
(`common/cellCloseChannel.ts`). Each grid drops a local cell that shows that session if it **has no
connection**, **comes after every cell on screen**, and the grid is in its **stored order** (the
default; no sort keys) (`src/composables/useCellCloseNotice.ts`, `src/components/cellsLeftByClose.ts`).
A connected cell keeps the exit-frame handling it had on `main`.

The server publishes only once tmux has **answered with a list that does not contain the id**. A
failed call is an answer only when it is tmux's own "no server running" or missing-socket line with
tmux's own status (`tmuxHoldsNothing` in `server/infra/process/tmux.ts`); a client that cannot
load names a missing file too, and says nothing (`announceOnceTmuxLacks` in
`server/session/cell-close-announce.ts`). Nothing else confirms an end:
a direct pty's own exit cannot rule out a tmux survivor under the same id, and a probe that failed
says nothing. It is asked from two places:

- **The close route** (`POST /api/session/:id/close`, and the review and issue cleanup that share
  `endTmuxSession`). It asks only when its own post-kill check found no tmux session. The response
  does not wait for the answer.
- **`reportPtyExit`**, when an agent's own ending closes its cell. This excludes:
  - a requested close, whose route speaks for it;
  - a shell, whose finished launcher keeps its result and its Relaunch;
  - a direct pty killed by a signal, which node-pty reports with code 0, so it would read as a
    clean end.

Both rules are pure, in `server/session/cell-close-rules.ts`. `server/session/cell-close-announce.ts`
holds the listener, and `server/index.ts` installs the production one through
`publishCellClosesOn`.

## Decisions

- **Only unconnected cells.** Review rounds 1 to 4 tried to let the push act on connected cells too,
  pairing it with their exit frame. Each round found new orderings in which a late push took a
  reopened cell, or in which one signal used up the other. A cell with no connection has no frame to
  pair with, so nothing is left to dedupe.
- **Only cells after the screen, and only in the stored order.** Removing a cell shifts every tile
  after it. Removing one on an earlier page would push a shown tile off its page and unmount it,
  which ends a command it was running and leaves an agent's socket without a handler. In the stored
  order, removing one after the last shown tile moves nothing on screen. A sorted order reads live
  status, remote activity and directory priorities, and a removal can change those (it re-reads
  activity, and can drop a directory's rank), so a shown tile could still move. A cell on screen keeps
  `main`'s exit-frame handling, which is not a delivery guarantee.
- **Fail closed when tmux cannot be asked.** On such a host nothing is announced, and its grids
  keep never-connected cells exactly as on `main`. Review rounds 4 to 6 each found a case where
  treating a direct pty as proof of the end let a push out while a same-id tmux survivor still ran.
- **Dropped without a terminate.** The cell is removed through the local half of a close
  (`dropCell`). The session is already over, and a terminate could reap whatever resumed the id since.
- **A channel of its own, not a field on the `sessions` row.** Every consumer of `sessions` reads a
  row as attention state.
- **Remote host cells are left alone.** Their session ids belong to another server.

## Not covered (tracked in #4086)

- A never-connected cell on a page **before** the one on screen, or any cell while the grid is
  sorted. It is left as on `main`.
- A connected cell that has no handler for its frame: one that mounted and was then paged away.
- A placement that lands after the push: an unplaced sweep or a spawn answer still in flight.
- A push delayed past the user resuming the same session, when that cell lands on a page not shown
  (the issue-start path places by manual index).
- A close while no page is open, while its pub/sub socket is down, or before its room join has
  reached the server (on load, reconnect or subscribe). The push is not replayed.
- The exit-frame path's own cases.

## Tests

- `test/server/session/cell-close-rules.spec.ts`: both rules, in both directions.
- `test/server/infra/process/tmux.spec.ts`: a loader error, or a tmux line with another status, is
  not read as "tmux holds nothing".
- `test/server/infra/process/tmux-routes.spec.ts`: the route answers before tmux does, and
  announces once tmux lists the session as gone. It stays silent in each of these cases:
  - its post-kill check still finds the session;
  - its post-kill check reads gone but the list still names the session;
  - the list cannot answer, including after a first check that saw a survivor;
  - the list throws;
  - terminate;
  - a rejected request.
- `test/server/routes/tmux-route-wiring.spec.ts`: the production dependencies, including the async
  probe.
- `test/server/session/pty/pty-exit.spec.ts`: an agent's own end is announced. A crash, a missing
  record, a shell, a requested close and a direct pty killed by a signal are not. Nor is a direct
  agent's clean end while tmux still lists its id or cannot answer.
- `test/server/session/cell-close-announce.spec.ts`: covers the listener, `announceOnceTmuxLacks`,
  the production wiring, and that `server/index.ts` installs it.
- `test/common/cellCloseChannel.spec.ts`: the push names a session by `sessionId` only.
- `test/src/components/cellsLeftByClose.spec.ts`: which cells a push takes, and which cells come
  after the screen, for each kind of page (first, middle, last, a claimed cell, zoomed, empty).
- `test/src/components/GridView.spec.ts`, under "the server's cell-close push":
  - an unconnected cell after the screen is dropped with no terminate;
  - an unconnected cell on the screen, on an earlier page, or in a sorted grid is left, and so is a
    connected one;
  - the focus hold is cleared;
  - malformed pushes are ignored.
