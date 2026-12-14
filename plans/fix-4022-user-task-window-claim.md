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
  MulmoTerminal's own state directory otherwise, where MulmoClaude never reads that `tasks.json`.
- A claim that throws fails the run as MulmoClaude's does: nothing is spawned and the tick logs it.
- MulmoTerminal has no manual "run now" for these tasks, so there is no unclaimed path to keep.

## Change

1. `package.json`: `@mulmoclaude/core` `^7.12.0`.
2. `server/backends/scheduler/scheduler.ts`: `buildUserTaskDefinitions` takes the window claim and
   each `run` asks it first; `initUserTaskScheduler` binds it to `createWindowClaimer` and the state root.
3. Tests: a claimed window does not spawn; the next window does; two hosts sharing one claim root
   spawn once between them; the claim lands under the state root with MulmoClaude's task id.
