# Automations lists system tasks after a failed scheduler reload (#4040)

## Problem

A Settings save rebuilds the system tasks through `reconcileSystemTasks` → `replaceSystemTasks`, which
unregisters the current system tasks and then runs the adapter's init. When that init fails (a
`state.json` that cannot be read or parsed — task-scheduler 2.0.0 rejects one), core's own task list
still holds the last successful init, and `GET /api/scheduler/tasks` reported it. Automations showed
tasks that were no longer registered and would not run.

## Fix

The route reports core's system tasks only while the running scheduler's state is loaded
(`stateLoaded`), or when no scheduler is running at all (`live === null`, where core's list is empty
anyway and the route specs mock it).

Keyed on `stateLoaded` rather than on the ids registered through `systemRegistrar`: core registers a
task only after its catch-up runs finish, so filtering on registered ids would hide every system task
during a normal (slow) catch-up.

## Comments

Several comments explained the seed-before-init ordering and the skill gate by "a run saves the whole
state map". Core now re-reads `state.json` and merges under its lock before every save, so those
reasons were replaced with the current ones; behaviour is unchanged.

## Not here

The seed's read-modify-write still runs outside core's `state.json.lock`. Moving the seed into core's
`initScheduler` (under the lock) is a change in `receptron/mulmoclaude`, after which this repo deletes
`scheduler-state-seed.ts`.

## Test

`test/server/backends/scheduler/scheduler-reconcile.spec.ts`: against the real core and route, a reload
over a corrupt state file reports no system task, and a reload after the file is removed reports it
again. Red before the fix.
