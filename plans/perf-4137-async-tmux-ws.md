# perf: no blocking tmux probe on a terminal WebSocket connect (#4137)

## Problem

After a server restart, every cell reconnects to a surviving tmux session. Measured on main (the
trace is in the #4137 issue comment): each reconnect ran four synchronous `tmux has-session` calls
on the event loop, plus the pane-mode watch's `display-message`:

- `ws-routes.ts` resolving the requested id (`liveSessionFacts`, `resolveClaudeSession`, and
  `refuseUnusableWorkspace` when the cwd is unusable);
- `ptyWouldReattach` from `reserveWorktreeEnvForSpawn`;
- `ptyWouldReattach` from the survivor-agent guard (once, or twice when it finds a survivor);
- `ptyWouldReattach` from `ptySpawn` itself, and on a claude cell from `spawnEntry` (and the token
  assignment when rotation is on) — the spawn's own attach-or-create decision.

Each blocks every other request, and every cell's terminal I/O, for as long as tmux takes to answer,
and a grid of cells reconnecting after a restart pays it once per probe per cell.

## Decision: keep every probe where it is, make it non-blocking

One probe per connection, reused, was considered and dropped. The code re-asks on purpose:
`spawnEntry` asks one statement before the spawn, so the time spent on provider resolution, git
probes and the settings file is not a window in which the answer goes stale. The survivor guard
asks again after its disk read (#1541), since a refusal on stale evidence is permanent for the
client. A shared answer would widen both windows back.

So:

- A probe already in an async function becomes `await tmuxHasSessionAsync` /
  `await ptyWouldReattachAsync`, at the same place: the id resolution, `refuseUnusableWorkspace`,
  `reserveWorktreeEnvForSpawn`, both survivor-guard probes, `syncDirectoryMcpForSpawnAsync`.
- The spawn's own probe is synchronous because `startAndWire`'s `start` is (its ordering against
  the buffered early frames is the fragile part). It is taken asynchronously right before each
  handler's last `clientStillConnected` check, with no `await` between it and the spawn, and handed
  to the synchronous spawn through a scope (`withKnownReattach`) that lasts only for that
  synchronous call. `ptyWouldReattach` answers from the scope for that id and probes tmux
  otherwise, so a caller outside the scope, or a spawn path that someday awaits inside, still gets
  a fresh synchronous answer rather than a stale one.

Inside the spawn, every caller now reads that one answer, where before each of `spawnEntry`, the
token assignment and `ptySpawn` asked separately: they can no longer disagree with one another.
The window between the probe and `tmux new-session -A` gains the synchronous work of the spawn
function (argv, settings file) — the same kind of time `spawnEntry`'s comment describes, and with
the same outcome it accepts: `-A` attaches or creates either way.

## Not done

- `pty-exit.ts` asks tmux synchronously when a pty exits. It is on the exit path, not the connect
  path, and its answer decides the exit frame that must go out before the reap; changing it is a
  separate ordering question.
- The pane-mode watch's `display-message` and the server's one-time tmux setup on listen.

## Invariants

- No `await` between the spawn's probe and the spawn.
- `ptyWouldReattach` outside a scope behaves exactly as before.
- The scope never outlives the synchronous call it wraps, even when the call throws.
