# fix: with every built-in task off, saved scheduler state is never loaded (#4018)

## Problem

`startTicking` returned before `reconcileSystemTasks` when there were no system tasks. Core's
`initScheduler` — reached only through that path — is the only call that loads `state.json`. So with
feed refresh, calendar sync and worklog all switched off:

- `GET /api/scheduler/tasks` served every user task as never run (`emptyState`);
- a user task's run saves core's whole in-memory state map, which had never been loaded — so the
  file was rewritten without any earlier history, the switched-off built-ins' included.

## Fix

Reconcile whenever anything is scheduled, also with an empty system set. `replaceSystemTasks([])`
already handles that set (it clears the adapter's list), and `initScheduler(…, [])` loads the state,
plans no catch-up and registers nothing.

## Scope

- A server with no task at all still does not load state or touch disk (unchanged; pinned by the
  existing "no tasks at all" spec). Its routes list only disabled user entries, which have no runs to
  show unless they ran under an earlier configuration — accepted.
- A user task that fires before the asynchronous init finishes could still save over an unloaded map.
  The window is the init's duration at boot; closing it means awaiting init before ticking, which
  the existing comment on `startTicking` rejects for the catch-up's sake.
