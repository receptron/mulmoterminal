# feat: show "working in background" while a turn's background tasks run (#3977)

## Problem

When Claude Code backgrounds work (`run_in_background` Bash, a background agent), the main turn
ends with `Stop`, so the cell reads idle / done while the work is still running. Worse, a
background agent's own `PreToolUse` lands after that `Stop` and puts `working` back on, where it
stays until the next main `Stop` — so the cell flickers between states depending on what is
running in the background.

## What the hooks say (measured, Claude Code 2.1.345)

A probe ran Claude Code in a scratch tmux socket with every hook event logged, one file per event,
and asked it to start a background `sleep 45` and a background agent (`sleep 20`, `ls`) and end
its turn.

- `Stop` carries `background_tasks`: an array of `{ id, type: "shell" | "subagent", status:
  "running", description, command | agent_type }`. The first `Stop` listed both; the last listed
  none.
- Every background completion starts a NEW main turn: the agent's hand-back and the shell's
  `<task-notification>` arrive as `UserPromptSubmit`, and that turn's `Stop` carries the shrunken
  list. So the last `Stop`'s list is the current answer; no completion hook is needed.
- Hooks fired inside a subagent carry `agent_id` and `agent_type`. The main agent's do not.
- `SubagentStart` / `SubagentStop` are not usable for counting: three `SubagentStop`s arrived with
  no `agent_type` and no matching `SubagentStart`.

## Design

Background work is a kind of working, worded differently — the same shape as `workPhase`.

Server:
- `background-tasks.ts` (pure): the number of `status: "running"` entries in a hook body's
  `background_tasks`, or undefined when the field is absent (an older Claude Code, another agent).
  An unknown status counts as not running, which falls back to today's behaviour.
- The activity record gains `background` (that count). `Stop` / `StopFailure` set it when the field
  is present; absent, nothing changes, so other agents and older versions behave as before.
- A `Stop` with background work running does not raise `waiting` and sends no push: the turn is
  not finished from the user's point of view (decided on #3977). The `Stop` that empties the list
  is the one that marks the cell done, beeps and pushes.
- A hook carrying `agent_id` does not set `working`: it is a subagent's tool call, not the main
  turn's.
- A detached session with background work is not reaped while it is not waiting (the reap would
  kill the build). Persisted across a restart with the rest of the record.

UI:
- `background` rides the session row, the activity seed, the session detail and the remote host
  relay. A cell whose main turn is not working but has background work reads as `working`, so every
  panel, colour and order treats it as busy.
- Its wording says "working in the background": the dot's tip and the roster badge. The dot holds
  still instead of pulsing, since the pulse is the main turn working.
- The attention sound keys on the same count: a working flag that drops while work is left running
  is not a finished turn.

Order (decided on #3977: the recommended one): no change to `gridOrder` — because the status is
`working`, `auto` puts the cell with the working ones and `statusChangedAt` keeps it with them,
untimed, instead of sorting it among finished cells. User-defined orders keep working unchanged.

## Not covered

- If a background task finishes and Claude Code does not start a turn for it, the cell stays
  "working in background" until the next `Stop`. Not seen in the probe.
- The phone (Firestore session activity) shows the plain state: that wire does not carry the count.
- A `Stop` without `background_tasks` (other agents, older Claude Code) is unchanged.
