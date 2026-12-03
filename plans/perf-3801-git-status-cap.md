# perf: a shared cap on git-status git processes (#3801, suggestion 4)

## Problem

The coalescers (#2164, #2196) share one read per worktree, but a grid of cells on different
worktrees still starts one git process each on the same poll tick. Where starting a process is slow
(Windows under load, #3801) those starts slow each other down, and the poll falls further behind.

## Change

- `server/infra/async/concurrency-limit.ts`: `concurrencyLimit(n)` returns a function that runs at
  most `n` jobs at once, first come first served. A finished job hands its slot straight to the next
  waiter. A thrown job frees its slot. A ceiling below 1 (or NaN) counts as 1.
- `server/git/git-status.ts`: both git steps of a read (`gitTopLevel`, the status read) go through
  one shared limiter, `MAX_CONCURRENT_STATUS_GIT`.
- The wait for a slot sits inside `timed`, so it counts toward the read's duration. On a machine
  that is behind, the queued reads therefore cross the slow-read threshold, and the reuse from #3812
  spaces them out instead of every cwd reading again on its next poll.

## Not covered

- The fallback (`readGitStatusParts`) runs its processes inside the one slot it already holds, so
  in that rare path more than the cap of processes can run at once.
- Other git callers (worktree listing, diff views) are not capped. They are user-driven, not polled.

## Verification

- `test/server/infra/async/concurrency-limit.spec.ts`: ceiling, order, release on throw, odd
  ceilings, and generated arrivals that never exceed the ceiling.
- `test/server/git/git-status-cap.spec.ts`: the number of git processes in flight never exceeds
  the cap across many worktrees; the wait counts toward the read's time; a throwing git frees its
  slot.
- Mutations: removing the limiter fails the first spec; moving the wait outside `timed` fails the
  second.
