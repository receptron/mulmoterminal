# fix: a cell's width waits for the agent's turn to end (#2943)

## Why

Every width change the pty sees costs a Claude cell one more copy of its screen in the tmux
history: Claude Code repaints the whole frame on SIGWINCH without clearing scrollback
(anthropics/claude-code#46834). #3751 stopped a window drag from sending every intermediate
width. Each single change that is left (enlarge, restore, a tile change, the window resized) still
costs a copy, and mid-reply that copy is the longest one.

Chosen with the maintainer: while the session's agent is in a turn, a new width is held, and it
is applied when the turn ends.

## The rule

`server/session/pty/held-width.ts`, `resizeDecision(working, applied, requested)` (pure):

- **Not working, or the pty's size not known:** the requested size goes at once.
- **Working, same width:** the requested size goes at once, since a height-only change adds no
  copy.
- **Working, new width:** only the height goes, at the width the pty has. The requested size is
  held.
- **Back to the pty's width while one is held:** nothing is held any more. An enlarge and a
  restore inside one turn cost no width change at all.

## Wiring

- `pty-connection.ts`, `applyResizeFrame`: asks the decision.
  - It records what was applied (`entry.appliedSize`) and what is held (`entry.heldSize`).
  - The tmux size check is told the size APPLIED, so it never forces tmux to the held width.
- `releaseHeldSize`: applies a held size and checks it.
- `lifecycle.ts`: a new `onTurnEnded` dep, called on the edge where `working` goes from true to
  false. `index.ts` wires it to `releaseHeldSize`, and passes the connection handlers
  `working: activity.get(id)?.working`.

Held in the server, not the browser, because the server holds the working flag and the size
check; the browser fits xterm at once either way.

## Trade-off

While a width is held, xterm in the browser has the new width and tmux the old one. The screen
can look cut or padded until the turn ends. That is the accepted cost.

## Known limits (from review)

- **A server restart in the middle of a turn:** the first reconnect attaches a new tmux client at
  the browser's size, before any resize frame. That is one width change. Holding it would mean
  reading the tmux window's size before attaching, which is not worth it for a restart mid-turn.
- **A turn that ended while the server was down:** the restored `working` flag stays true until
  the next turn's Stop, as it already does for the working dot (`registry.ts`, the hydration
  comment). A width asked for in that span is held until then.
- **A pty that exits as the turn ends:** `releaseHeldSize` is called from inside the activity
  update. A failing callback is caught and logged in `lifecycle.ts`, so the update still publishes
  and persists.

## Tests

- `held-width.spec.ts`: each case above, plus a generated property over sequences of requests in
  a turn. The width never moves inside a turn, and the held size (or the applied one) is the size
  asked for last.
- `pty-connection-held-width.spec.ts`: the connection holds, checks tmux against the applied size,
  releases once, and drops the held width on a return.
- `lifecycle.spec.ts`: `onTurnEnded` fires once, on true to false only.
