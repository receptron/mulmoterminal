# fix: request paths ask tmux asynchronously (#3851)

## Problem

The session lists, the occupancy check, the worktree list / cleanup, the worktree session limit,
the surviving-sessions list and the remote host session list read tmux through
`tmuxAttachedCounts()` / `tmuxListSessionIds()` / `tmuxSessionActivity()`, which run `spawnSync`.
Each call blocks the event loop for one tmux round trip, so input frames for every cell wait.
On Windows with psmux, where starting `tmux.exe` is slow, this showed up as typing lag.
`spawnCapture.ts` already states the rule: anything reachable from an HTTP handler uses
`spawnCaptureAsync`.

## Change

- `server/infra/process/tmux.ts`: add `tmuxAttachedCountsAsync`, `tmuxSessionActivityAsync`,
  `tmuxListSessionIdsAsync` beside the sync forms (same arguments, same parsers, same
  "unanswered" value).
- `runningSessionKeys()` (and so `survivorSnapshot()`) becomes async; `withAttached` in
  `session-routes.ts` becomes async.
- Every request-path caller listed in the issue awaits the async forms; independent reads run
  together with `Promise.all`.
- `hostSessionList.ts` read the session ids twice; it now reads them once and uses that list for
  both the work lookup and the listable input.
- The manual cleanup route (`POST /api/tmux/cleanup-orphans`) runs the idle sweep while answering
  a request, so it gets `sweepIdleSessionsAsync`: the same decision, its three reads async.
- The sync forms stay for the boot report (`on-listening.ts`) and the boot / timer sweep
  (`sweepIdleSessions`), which answer no request.

## Out of scope

- `tmuxKillSession` stays sync, including inside the async sweep: it runs once per session the sweep
  actually ends, not on every poll.
- Other sync tmux helpers used per session (`tmuxHasSession`, `tmuxAttachedClientCount`, ...).

## Tests

- `test/server/infra/process/tmux-request-reads-async.spec.ts`: each async form uses only the async
  spawn with the sync form's arguments, answers the "unanswered" value without rejecting, and
  answers what the sync form answers over generated tmux output (seeded).
- `test/server/session/reaping/sweep-idle-sessions-async.spec.ts`: the async sweep lists through
  the async spawn only, and over seeded generated tmux answers decides exactly what the sync sweep
  decides (the cases are asserted to reach every decision: reaped, held back, recent, unclear).
- Specs that mock `tmux.ts` now mock the async names, so none reaches a real tmux.
