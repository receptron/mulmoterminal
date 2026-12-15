# fix: a cell that never connected misses its session being closed (#4073)

## Problem

The decision to close a cell travelled only in the exit frame on that cell's own socket. A cell
on a tiled page not on screen has no socket, so it never heard the decision. That covers a cell
after a reload, and a `reveal: false` worker (#4066). The cell stayed and counted toward the cell
limit. When its page was shown, it connected and the server resumed the session from its
transcript.

## Change

The server announces "this session's cell should close" by session id, on a pub/sub channel of
its own, `cell-close` (`common/cellCloseChannel.ts`). It does so in two places:

- **`endTmuxSession` with `closeCell`** (`POST /api/session/:id/close`), only once the end is
  confirmed (`sessionConfirmedGone`): no tmux on the host, or `tmux list-sessions` answered
  without the id. An unanswered probe announces nothing. This is the only announcer for a
  requested close. The pty exit that follows runs even when killing tmux failed, so it must not
  speak for it.
- **`reportPtyExit`**, where `shouldCloseEndedCell` decides the agent ended on its own, except
  for a requested close (`announcesCellClose`) and except for a shell. A finished launcher or bot
  job keeps its result and its Relaunch.

Both rules are pure, in `server/session/cell-close-rules.ts`.
`server/session/cell-close-announce.ts` holds the listener. `publishCellClosesOn` is the
production wiring that `server/index.ts` installs once pub/sub exists.

The grid subscribes in `src/composables/useCellCloseNotice.ts`. For every cell of this server
showing the session (`src/components/cellsLeftByClose.ts`), connected or not, it does three
things:

- releases the slot without terminating it;
- clears any focus hold the cell never consumed;
- drops the cell through the local half of the close (`dropCell` in `GridView.vue`), which also
  records it in the reopen list.

It also remembers the id (`closedByServer`, the most recent closes of this page load). The unplaced
sweep skips that id, and `placeSpawnedChat` returns false for it so a caller neither files nor
navigates to a chat that has no cell.

A cell that closed itself on its exit frame marks the id (`noteClosedByFrame`), and the push for
that same close is then spent. Without this, a push delayed on the pub/sub socket could take a cell
the user had reopened since. The mark lapses after a minute, so a push that never arrived cannot
swallow a later close of the same id.

## Decisions

- **Every matching cell goes, not only the unconnected ones.** Holding a connected cell back for
  its exit frame is not safe in two cases:
  - A cell paged away keeps its socket open but has no mounted handler to hear the frame.
  - A cell whose socket opened while the server was still admitting it gets a plain close and
    retries, which resumes the session.

- **Release, never terminate.** By the time the push lands, the id may already be resumed in
  another tab or another cell. A terminate would reap that process.
- **A channel of its own, not a field on the `sessions` row.** Every consumer of `sessions` reads
  a row as attention state. The reap's `closed` row is also published for a crash and for a kept
  worktree, and those must keep their cell.
- **Remote host cells are left alone.** Their session ids belong to another server.

## Not covered

- A close while no page is open, or while this page's pub/sub socket is down. The push is not
  replayed, so that cell still resumes when it next connects.
- A requested close whose end is not confirmed is not announced, so such a cell is kept. Its exit
  frame still reports a requested close, as on `main`: #4086.
- A server-decided close through the exit frame still sends a terminate, and a fresh launch paged
  away before its session id reached the grid misses both signals: #4086.

## Tests

- `test/src/components/cellsLeftByClose.spec.ts`: which cells go.
- `test/src/components/GridView.spec.ts`, under "the server's cell-close push":
  - the matching cell goes, including one on a page not on screen;
  - connected, connecting and disconnected cells go with no terminate sent;
  - neither an unplaced sweep in flight nor a late spawn result puts the cell back;
  - a push for a close the cell's own frame already made is spent, unless the mark is old;
  - the focus hold of a cell that never mounted is cleared;
  - a malformed push is ignored.
- `test/server/infra/process/tmux-routes.spec.ts`:
  - close announces once the session is confirmed over, not while tmux survives or cannot answer;
  - terminate and rejected requests never announce.
- `test/server/routes/tmux-route-wiring.spec.ts`: the production route deps use the announcer.
- `test/server/session/pty/pty-exit.spec.ts`:
  - an exit is announced exactly when an agent's own ending closes its cell;
  - nothing is announced for a crash, a missing record, a shell, or a requested close;
- `test/server/session/cell-close-rules.spec.ts`: both rules, both directions.
- `test/src/components/terminalCellEndedExit.spec.ts`: a frame close marks the id, a kept cell does not.
- `test/server/session/cell-close-announce.spec.ts`: the listener, a listener that throws, the
  production wiring, and that `server/index.ts` installs it.
