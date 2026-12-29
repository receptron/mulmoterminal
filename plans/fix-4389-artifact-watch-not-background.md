# fix: an artifact comment watch does not keep a cell in the background (#4389)

## Problem

A claude.ai artifact watch is listed in `Stop`'s `background_tasks` as running for as long as the
session watches. `runningBackgroundTasks` counted it, so the cell never read done, made no sound,
sent no push, and a detached session was never reaped.

## What the hooks say (measured, Claude Code 2.1.358)

- Watching turn, and the next unrelated turn: one entry, `{ id, type: "monitor", status: "running",
  description: "live updates for artifact <url> (watch requested)" }`, with no `command`.
- After `unwatch`: `[]`.
- A Monitor tool wait: the same `type` and `status`, its own `description`, and a `command`.

## Design

`runningBackgroundTasks` leaves out an entry only when all three hold: `type` is `monitor`, there is
no `command`, and `description` starts with `live updates for artifact `.

- Not on `type` alone: a Monitor tool's wait is work the agent waits for (#3977).
- Not on `type` and a missing `command` alone: the Monitor tool can wait on a WebSocket, which has
  no command to report.
- Only the start of the description: the binary holds several endings (`auto-armed on publish`,
  `attached via /artifacts`, `resume requested`).

None of this shape is documented. If the wording changes, the watch is counted again, as before
this fix. A WebSocket Monitor whose own description opens with the same words would be read as done;
the prefix is not narrowed to the artifact URL, since only one of its forms was seen in a hook.

## Not covered

- The hook of a watch armed by a publish, and of a WebSocket Monitor, were not recorded.
- A background server that never ends, and `idle_prompt` during background work: #4386.
