# fix: release a worktree launch claim whose socket closed mid-connect (#4149)

## Problem

`refuseSecondWorktreeSession` takes a launch claim and releases it through `ws.once("close", ...)`.
It runs after earlier awaits in the same connect (`ensureWorktreeEnv` on a fresh spawn). A socket
that closed during one of them has already fired `close`, so the listener never runs, and the claim
stays counted in memory until the server restarts. Every later fresh launch in that worktree reads
as contended and is refused.

## Fix

`releaseOnClose(ws, release)` in `server/routes/ws-accept.ts`: listen for `close` on an open socket,
release at once otherwise. The connect still stops at its `clientStillConnected` check, so nothing
spawns for the closed socket; only the claim no longer leaks.

## Tests

- `test/server/routes/release-on-close.spec.ts`: an open socket gets a listener and no release; a
  socket in each non-open state is released at once with no listener.
- `test/server/routes/ws-restart-reattach.spec.ts`: a claude connect whose socket closes during the
  worktree-env await takes one claim and releases it, and spawns nothing. An open one keeps it.

Found during the review of #4147 (closed).
