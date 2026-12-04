# Keep an idle cell's state time across a restart (#3846)

## Problem

A grid order keyed on `statusChangedAt` reads each cell's `Activity.at`. The restart file
(`~/.mulmoterminal/activity-state.json`) keeps only sessions that are `working` or `waiting`, so
every idle cell comes back from a restart with no time, counts as the oldest, and falls to the
manual order. A `done` cell becomes idle the moment the user views it (`setWaiting(false)` on the
`view` frame), so most cells are idle and the order after a restart has little to do with the one
before it.

Hydration already restores the file's `at` rather than the restart's time, so "a restart does not
move a cell's time" is the intent; idle cells were simply never written.

## Change

- `buildActivitySnapshot` also keeps an idle session whose `at` is known. One with no `at` carries
  nothing a restart would lose, so it is still left out.
- The file is bounded: after merging, at most `IDLE_ACTIVITY_KEEP_MAX` idle entries are kept,
  newest `at` first. Working and waiting entries are never dropped by the bound.

## Decisions

- **No new order key.** `statusChangedAt` keeps its meaning; the time it reads simply survives the
  restart, so the order after a restart is the order before it and no config changes.
- **Not pruned on reap.** `reap` also runs when a pty exits, which can happen as the server goes
  down; persisting a removal there could wipe the idle times on the very restart this is for. The
  count bound handles the ids of closed cells instead. In memory nothing changes: a reaped session's
  record is dropped as before, and an owned one leaves the file on the next persist as before.
- **The bound applies to foreign entries too.** Dropping another instance's oldest idle time only
  loses a sort time; it cannot revive or drop a working/waiting session, which is what the ownership
  rule protects.

## Not covered

- The time is "when the cell entered its current state". For an idle cell that is when it was
  viewed, not when its turn ended. The pre-restart order uses the same value, so the request (start
  from the pre-restart order) is met; a separate "last turn ended" key would be a later change.
