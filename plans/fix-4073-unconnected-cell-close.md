# fix: a cell that never mounted misses its session being closed (#4073)

## Problem

The decision to close a cell travelled only in the exit frame on that cell's own socket. A cell
that never mounted during this page load has no handler for it: a cell on a tiled page not on
screen after a reload, or a `reveal: false` worker (#4066). The cell stayed and counted toward the
cell limit. When its page was shown, it connected and the server resumed the session from its
transcript.

## Change

Every close decision gets an id (`closeId`). The exit frame carries it, and the server also
announces the decision, `{ sessionId, closeId }`, on a pub/sub channel of its own, `cell-close`
(`common/cellCloseChannel.ts`). It announces from two places:

- **The close route** (`POST /api/session/:id/close`, and the review and issue cleanup that share
  `endTmuxSession`). The route stores the id on the live entry, so the exit frame names the same
  decision. After the response, without blocking, it confirms the end:
  - a live entry that was a direct pty before the reap ended with it;
  - otherwise it asks `tmuxHeldSessionIdsAsync`. It announces only if tmux answered without the id.
    An unanswered probe announces nothing. A cached "no tmux" from a boot probe is not trusted.
- **`reportPtyExit`**, when an agent's own ending closes its cell. This excludes a requested close,
  whose route speaks for it, and a shell, whose finished launcher keeps its result and its Relaunch.

Both rules are pure, in `server/session/cell-close-rules.ts`. `server/session/cell-close-announce.ts`
holds the listener. `publishCellClosesOn` is the production wiring that `server/index.ts` installs.

The page keeps one record of what it has seen, in `src/composables/useCellCloseNotice.ts`. That
record lives for the page load and has no size limit: forgetting an entry would let a late
duplicate act again.

- **A decision acts once, on its first authoritative sighting.** The push is authoritative. So is
  the exit frame of an agent's own end, since that program has exited.
- **On the push**, every local cell showing the session is released (never terminated, because the
  id may already be resumed elsewhere) and dropped through the local half of the close (`dropCell`).
- **A requested close's frame is not authoritative.** It can follow a failed kill. It records only
  that its cell is gone, and when. When the confirming push arrives:
  - a cell showing the session that the user reopened since stays;
  - so does one placed automatically by a request begun after that frame;
  - one placed automatically by a request begun before it is stale, and goes.
- **Placements.** The unplaced sweep and every `placeSpawnedChat` caller take `closeSeqNow()` when
  their request begins:
  - `useChatLauncher`;
  - `useIssueStart`;
  - `libraryPromoteStart`;
  - `SkillEvalPanel`.

  A session whose close was seen after that point is not inserted, and `placeSpawnedChat` returns
  false. A resume begun after the close is inserted.

## Decisions

- **Connected cells go too.** A connected cell cannot safely be left to its frame:
  - a paged-away cell keeps its socket but has no handler to hear the frame;
  - a cell still being admitted gets a plain close and retries.
- **A decision id, not timing.** Earlier rounds paired the frame and the push by session id and
  then by a time window. Each version let a late push take a cell reopened since, or swallow a
  later, unrelated close.
- **A channel of its own, not a field on the `sessions` row.** Every consumer of `sessions` reads a
  row as attention state.
- **Remote host cells are left alone.** Their session ids and decisions belong to another server.
- **One cell per session.** The launch form marks open sessions busy, and adoption and placement
  skip an id already present. So the cell a frame closes is the only one showing its session.

## Not covered

- A close while no page is open, or while this page's pub/sub socket is down. The push is not
  replayed.
- A push delayed past the user resuming the same session on a page that never got the frame for it.
  The push then takes the resumed cell. Closing this needs an ordering between the server's decision
  and the page's placement that no client clock gives.
- The exit-frame path, left as on `main` and filed as #4086:
  - a frame-driven close still sends a terminate;
  - a requested close's frame after a failed kill still closes its own cell;
  - a fresh launch paged away before its id reached the grid misses both signals.

## Tests

- `test/server/session/cell-close-rules.spec.ts`: both rules, both directions.
- `test/server/infra/process/tmux-routes.spec.ts`: the route announces under its stored id when
  tmux answers without the session, or at once for a direct pty. It is silent when tmux holds the
  session, cannot answer, or throws, and for terminate or a rejected request.
- `test/server/routes/tmux-route-wiring.spec.ts`: the production deps. The entry gets the id, the
  probe is the async one, and direct-pty detection is checked for each entry shape.
- `test/server/session/pty/pty-exit.spec.ts`:
  - the frame and the push carry the same id;
  - the route's stored id reaches the frame;
  - nothing is announced for a crash, a missing record, a shell, or a requested close.
- `test/server/session/cell-close-announce.spec.ts`: the listener, the production wiring, and that
  `server/index.ts` installs it.
- `test/src/composables/serverMessage.spec.ts`: the frame's id is read only from a non-empty string.
- `test/src/components/terminalCellEndedExit.spec.ts`: a frame close notes its decision. A kept
  cell, or a frame with no id, notes nothing.
- `test/src/components/GridView.spec.ts`, under "the server's cell-close push", covering each
  ordering of frame, push and placement above, plus:
  - an off-page cell;
  - connected, connecting and disconnected cells, with no terminate sent;
  - the focus hold;
  - malformed pushes.
- `test/src/components/cellsLeftByClose.spec.ts`: which cells a push takes.
