# Fix #3871: verify-scratch start inherits CLIENT_PORT

## Problem

`scripts/verify-scratch.ts start` spawns the launcher with the caller's whole environment (plus
`HOME`, minus `TMUX_TMPDIR`). A cell of a MulmoTerminal started with `yarn dev` carries
`CLIENT_PORT`, and the scratch server then mounts the dev-UI redirect: every page request goes to
the live dev Vite server, and `start`'s readiness check fails.

## Fix

- `scratchServerEnv(parentEnv, home)` in `scripts/verify-scratch-plan.ts`: a copy of the
  environment with `HOME` set and `TMUX_TMPDIR` and `CLIENT_PORT` removed. Pure, so the spec covers it.
- `launch()` uses it instead of building the environment inline.
- The skill's Launch section names both dropped variables and why.

## Scope

`CLIENT_PORT` is the inherited variable the server reads to decide what it serves. `TMUX` /
`TMUX_PANE` reach the server too, but every tmux call that reaches a tmux server names its own
socket, so they do not steer it; `MULMOTERMINAL_PORT` / `MULMOTERMINAL_SESSION_ID` are set per
session for the scratch server's own cells. `MULMOTERMINAL_HOST` is an operator's explicit choice
and is not set in a cell, so it is kept.

`launch()`'s wiring is guarded on the helper's source in the same spec: its spawn passes
`scratchServerEnv(process.env, …)`, and `process.env` is read nowhere else in the file.

## Verification

From a shell that has `CLIENT_PORT` set, `start` comes up and `GET /` answers 200 with this
checkout's page; before the fix the same command reported that the server did not come up.
