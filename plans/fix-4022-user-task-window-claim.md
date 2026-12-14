# fix: run a tasks.json user task once per window across hosts (#4022)

## Problem

MulmoClaude and MulmoTerminal both read `<workspace>/config/scheduler/tasks.json` and both register
every enabled entry as `user.<id>`. When MulmoTerminal's workspace is the managed one (`~/mulmoclaude`)
and both apps are running, each fires the task on its own tick, so the prompt runs twice per window.

Traced, not reproduced: both registrations and both tick loops are in the code, and MulmoClaude fixed
its side on the same reading (`@mulmoclaude/core` 7.12.0, `createWindowClaimer`).

## Decision

- Before each scheduled run, claim the task's window with core's `createWindowClaimer`, under the
  task id `user.<id>` MulmoClaude claims under. A window someone already claimed does not run here.
- The claim root is `hostStateRoot`, the root skill schedules already claim under: the workspace
  itself when it is the managed one (shared with MulmoClaude, which claims under its workspace), and
  MulmoTerminal's own state directory otherwise. Both hosts must recognise the SAME directory as the
  managed workspace: if only MulmoClaude is pointed at a custom one and MulmoTerminal is launched
  there, both read the file but claim under different roots (the launcher's setting has to match
  `MULMOCLAUDE_WORKSPACE_PATH`, as the config guides already say).
- A run claims with the task **as `tasks.json` states it when the window comes due**, re-read then,
  and uses that prompt and name. MulmoClaude edits a task in place and claims with the live entry,
  so a run holding the prompt read at boot could take the window and leave the edited prompt unrun.
  A task removed, disabled or moved to another schedule since boot is neither claimed nor run here
  (the old registration is for a schedule the file no longer has; "same schedule" is core's
  `isSameSchedule`, the comparator MulmoClaude uses). The read before the claim is the snapshot: an
  edit that lands while this host is waiting on the claim does not reach that run.
- A claim that throws fails the run as MulmoClaude's does: nothing is spawned and the tick logs it.
- MulmoTerminal has no manual "run now" for these tasks, so there is no unclaimed path to keep.

## Change

1. `package.json`: `@mulmoclaude/core` `^7.12.1` (7.12.0 adds the claimer; 7.12.1 merges the
   scheduler `state.json` under a lock, so two hosts recording runs through core do not overwrite
   each other; the state seed this host writes at boot is outside that lock, which predates this change).
2. `server/backends/scheduler/user-task-entries.ts` (new, pure): which entries are registerable
   (moved unchanged out of `buildUserTaskDefinitions`; old and new were run side by side over
   generated task lists and agreed) and `currentUserTask`, the live entry for one id and schedule.
3. `server/backends/scheduler/scheduler.ts`: `buildUserTaskDefinitions` takes the window claim and a
   reader of the live file; each `run` re-reads, then claims, then runs the live prompt.
   `initUserTaskScheduler` binds both to `createWindowClaimer`, the state root and `loadUserTasks`.
4. Tests: a claimed window does not spawn; the next window does; two hosts sharing one claim root
   spawn once between them; a claim that throws escapes with nothing spawned or recorded; an edit
   after registration runs the new prompt; a removed, disabled or rescheduled task is neither claimed
   nor run; the claim lands under the state root with MulmoClaude's task id.
