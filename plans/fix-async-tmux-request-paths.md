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
- The sync forms stay for the boot report (`on-listening.ts`) and the idle reap
  (`reap-idle-sessions.ts`), which answer no request.

## Out of scope

- `sweepIdleSessions` is also reachable from a manual sweep route in `app-routes.ts`, and it uses
  the sync reads and `tmuxKillSession`. The issue keeps the reap sync; converting it is separate.
- Other sync tmux helpers used per session (`tmuxHasSession`, `tmuxAttachedClientCount`, ...).

## Tests

- `test/server/infra/process/tmux-request-reads-async.spec.ts`: each async form uses only the async
  spawn with the sync form's arguments, answers the "unanswered" value without rejecting, and
  answers what the sync form answers over generated tmux output (seeded).
- Specs that mock `tmux.ts` now mock the async names, so none reaches a real tmux.
