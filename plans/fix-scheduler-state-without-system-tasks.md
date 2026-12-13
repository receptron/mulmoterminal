# fix: with every built-in task off, saved scheduler state is never loaded (#4018)

## Problem

`startTicking` returned before `reconcileSystemTasks` when there were no system tasks. Core's
`initScheduler` — reached only through that path — is the only load of `state.json` into core's live state map. So with
feed refresh, calendar sync and worklog all switched off:

- `GET /api/scheduler/tasks` served every user task as never run (`emptyState`);
- a user task's run saves core's whole in-memory state map, which had never been loaded — so the
  file was rewritten without any earlier history, the switched-off built-ins' included.

## Fix

Reconcile whenever anything is scheduled, also with an empty system set. `replaceSystemTasks([])`
already handles that set (it clears the adapter's list), and `initScheduler(…, [])` loads the state,
plans no catch-up and registers nothing.

## Scope

- An idle boot (no valid enabled task) still skips init (unchanged; the existing "no tasks at all"
  spec checks that). Until a Settings change reconciles, user entries with a string id get default
  state and other entries pass through unchanged.
- Left as they were on `main`, where they already applied (this change narrows neither):
  - **an init that fails or has not finished**: ticking does not wait for it, so a user run's save can
    still write a map that was never loaded. Seen with a failing log-directory `mkdir` in core, which
    aborts init before the load. Closing it means gating saves on a successful load (core) rather
    than delaying ticks, which the comment on `startTicking` rejects;
  - **whole-snapshot saves**: core writes the full map, so a save racing a Settings reload, or
    MulmoClaude updating the same managed-workspace file, can restore older counters. Fixing that
    needs serialised read-modify-write, across hosts for the shared file.
