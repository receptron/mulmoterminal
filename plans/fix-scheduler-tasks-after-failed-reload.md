# Automations lists system tasks after a failed scheduler reload (#4040)

## Problem

A Settings save rebuilds the system tasks through `reconcileSystemTasks` → `replaceSystemTasks`, which
unregisters the current system tasks and then runs the adapter's init. When that init fails (a
`state.json` that cannot be read or parsed — task-scheduler 2.0.0 rejects one), core's own task list
still holds the last successful init, and `GET /api/scheduler/tasks` reported it. Automations showed
tasks that were no longer registered and would not run.

## Fix

The route stops reporting core's system tasks once a replacement fails (`systemReloadFailed`, set in
`reconcileSystemTasks`'s catch and cleared by the next replacement that succeeds).

Not gated on `stateLoaded`: that stays false through a first load's catch-up runs, during which core
already lists the tasks it is about to register — gating on it emptied Automations on a healthy boot
(Codex, round 1). Not gated on the ids registered through `systemRegistrar` either, for the same reason:
core registers only after its catch-up runs finish.

## Comments

Several comments explained the seed-before-init ordering and the skill gate by "a run saves the whole
state map". Core now re-reads `state.json` and merges, normally under its lock, before every save, so those
reasons were replaced with the current ones; behaviour is unchanged.

## Not here

The seed's read-modify-write still runs outside core's `state.json.lock`. Moving the seed into core's
`initScheduler` (under the lock) is a change in `receptron/mulmoclaude`, after which this repo deletes
`scheduler-state-seed.ts`.

## Test

`test/server/backends/scheduler/scheduler-reconcile.spec.ts`: against the real core and route, a reload
over a corrupt state file reports no system task, and a reload after the file is removed reports it
again (red with no gate); and while a boot catch-up is held open, the task is listed (red with a
`stateLoaded` gate).
