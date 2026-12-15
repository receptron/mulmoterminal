# fix: a cell that never connected misses its session being closed (#4073)

## Problem

The decision to close a cell travels in the exit frame on that cell's own socket. A cell whose
terminal never connected in this page load has no socket, so it never hears that decision. That
happens to a cell on a tiled page not on screen: after a reload, or a `reveal: false` worker (#4066).
The cell stays and counts toward the cell limit. When its page is shown it connects, and the server
resumes the session from its transcript.

## Change

The server already decides "this cell should close" in two places. Each now also announces it by
session id on a pub/sub channel of its own, `cell-close` (`common/cellCloseChannel.ts`):

- `endTmuxSession` with `closeCell` (`POST /api/session/:id/close`), once no tmux session is left.
  This covers a session with no live entry too (a tmux orphan after a restart), where no pty exit
  ever runs.
- `reportPtyExit`, where `shouldCloseEndedCell` already decides to mark the session placed.

`server/session/cell-close-announce.ts` holds the listener, set in `server/index.ts` once pub/sub
exists, in the same shape as `onPtyRegistered`.

The grid subscribes (`src/composables/useCellCloseNotice.ts`). It drops, through its normal close
path, every local cell showing that session whose terminal is not connected
(`src/components/cellsLeftByClose.ts`). A connected cell is left to its exit frame and its own
teardown.

## Decisions

- **A channel of its own, not a field on the `sessions` row.** Every consumer of `sessions` reads a
  row as attention state. The reap's `closed` row is published for a crash and a kept worktree too,
  and those must keep the cell.
- **The route announces only once the session is over.** A cell connecting to a tmux session the
  route could not kill reattaches to it; it does not resume.
- **A duplicate announcement is harmless.** When the close route ends a live session, both the route
  and the pty exit announce. The second finds no cell.
- **Not connected, not merely not mounted.** A slot that is reconnecting is as deaf to the frame as
  one that never connected, and its reconnect would resume the session the same way.
- **Remote host cells are left alone.** Their session ids belong to another server.

## Not covered

- A close while no page is open, or while this page's pub/sub socket is down: the push is not
  replayed. The cell still resumes when it next connects.

## Tests

- `test/src/components/cellsLeftByClose.spec.ts`: which cells go, both directions.
- `test/src/components/GridView.spec.ts`, "the server's cell-close push": a push drops the
  unconnected cell only, leaves a connected one, and ignores a malformed push.
- `test/server/infra/process/tmux-routes.spec.ts`: close announces once ended, not while tmux
  survives; terminate and rejected requests never announce.
- `test/server/routes/tmux-route-wiring.spec.ts`: the production wiring uses the announcer.
- `test/server/session/pty/pty-exit.spec.ts`: announced exactly when the session is marked placed.
- `test/server/session/cell-close-announce.spec.ts`: the listener, and that a throwing one is logged.
