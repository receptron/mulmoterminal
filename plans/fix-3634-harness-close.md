# fix: the headless preview's harness close waits on the browser (#3634)

## What was observed

`test/server/backends/headlessPreview.spec.ts` times out on Windows, Node 24 only: Windows (daily)'s
24.x leg failed every run after #3624, and Windows (PR) (also Node 24) failed on most PRs, while the
26.x leg passed every time. #3634 blamed `ws` 8.23.1 and pinned 8.23.0, but the failures continued
with the pin, and the `ws` puppeteer resolves was 8.23.0 on passing and failing commits alike.

## Where it stops

Diagnostic PR #3643 timed every await in `runPagesHeadless` and lowered Puppeteer's
`protocolTimeout` to 30 s, then ran the spec nine times on Windows Node 24. Four runs failed; in each,
the only step that started and never ended was `harness.close` — `server.close()` on the loopback
server that serves the harness page. No browser call hung.

## Why

`server.close()` resolves once every connection has ended. Chrome keeps sockets open to the
harness — including preconnected ones it never sends a request on — until the browser exits, and
`runPagesHeadless` closes the browser only AFTER the harness. Measured locally against
`serveHarness()` with a raw socket:

| connection state | Node 24.22 | Node 26.12 |
|---|---|---|
| connected, nothing sent | never closes | closes |
| request headers half sent | never closes | never closes |
| keep-alive after a finished request | closes | closes |

So whether a run hangs depends on whether Chrome happens to hold such a socket at that moment, and
Node 24 hangs on the common case (the preconnect) where Node 26 does not.

## Fix

`close()` calls `server.closeAllConnections()` after `server.close()`. The harness exists for one
run, the run is over when it is closed, and nothing in flight on it is worth finishing.

Not chosen: closing the browser first. It would also break the cycle, but leaves the harness's close
depending on what a client does, which is the rule the new spec pins instead.

## Verification

- `test/server/backends/headlessHarnessClose.spec.ts`: close returns within a bound with no
  connection, a preconnect, a half-sent request, a keep-alive, and all three at once. Without the fix
  it fails the preconnect, half-sent and combined cases on Node 24, and the half-sent and combined
  cases on Node 26.
- Windows (PR) on this change, and the diagnostic PR re-run with the fix for repetitions.

## Left for a separate change

- Lifting the `ws` pin (`dependencies.ws` and `resolutions.ws`), which this shows was not the cause.
- Windows (daily) saves its `node_modules` cache only when the job succeeds, so a red 24.x leg keeps
  restoring the tree from before the lockfile changed. That did not cause this hang (the trees match
  after install), but it slows every red run.
