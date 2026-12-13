# fix: a repeated id in tasks.json stops the whole scheduler (#4017)

## Problem

`initUserTaskScheduler` registers every user definition on the task manager in a loop. Two enabled,
valid entries with the same `id` make the second `registerTask` throw (`Task "user.a" is already
registered`), so `startTicking` is never reached: no user task and no built-in task (feed refresh,
calendar sync, worklog) runs. `scheduler-boot.ts` catches it and the app keeps running, so the only
sign is a log line.

## Fix

The rule lives in the pure `buildUserTaskDefinitions`: a repeated id keeps its **first registerable**
entry and skips the rest with a warning. "Registerable" matters: an earlier entry that is disabled or
invalid does not claim the id, so it cannot hide a valid later one. An interval must also be a finite
number: `1e309` in JSON parses to Infinity, which passed the positivity check, claimed the id, and
then never ran.

## Scope

- Only user tasks can collide here: built-in ids are fixed and prefixed differently (`user.` vs
  `system`).
- The Automations screen still lists every entry in the file (the route mirrors it); marking the
  skipped copy there needs the route to expose registration status — not part of this fix.
