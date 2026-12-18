# perf: fewer blocking tmux probes on a terminal WebSocket connect (#4137)

## Problem

After a server restart, every cell reconnects to a surviving tmux session. Measured on main (the
trace is in the #4137 issue comment): each reconnect ran several synchronous `tmux has-session` calls
on the event loop. They came from:

- the id resolution (`liveSessionFacts`, `resolveClaudeSession`);
- `ptyWouldReattach` from `reserveWorktreeEnvForSpawn`;
- `ptyWouldReattach` from the survivor-agent guard (once, or twice when it finds a survivor);
- the spawn's own attach-or-create decision (`ptySpawn`, and on a claude cell `spawnEntry`).

Each blocks every other request, and every cell's terminal I/O, for as long as tmux takes to answer.

## Decision: make non-blocking only the probes inside the per-session turn, before the id is announced

The reservation and the survivor guard run inside the `sessionConnects` turn and before
`announceSession`. Both already sit among awaits (the worktree env, the survivor's disk evidence), so
their probes become `await ptyWouldReattachAsync(...)` at the same place. No new interleaving class is
opened there, and the browser has not been told an id yet.

The id resolution and the spawn's own probe stay synchronous, as on main. The first version of this
PR made them non-blocking too, and review round 1 showed what that opens:

- An await between `announceSession` and the spawn lets a second socket carrying the announced id
  find no pty and mint again. A launcher then runs twice.
- A stop request that completes during the final probe is undone: the open connection recreates the
  session.
- An answer taken before the spawn's synchronous preparation goes stale if the pane dies meanwhile.
  A codex cell then tails the wrong rollout.
- An await before the per-session lock makes the lock's order follow probe completion rather than
  arrival.
- On an unusable directory, a stop request between the two resolution probes can let a fresh
  launcher start in the default workspace.

Closing each of those would touch all six handlers and the terminate routes, for a gain of one
probe's time each.

## Also fixed: a worktree claim taken for a socket that already closed

`refuseSecondWorktreeSession` takes a launch claim and releases it on the socket's `close`. A socket
that closed during an earlier await has already fired `close`, so the listener never ran: the claim
was held until restart, and every later fresh launch in that worktree read as contended. This
predates the PR (the worktree env await already allowed it). `releaseOnClose` (`ws-accept.ts`) now
releases at once for a socket that is no longer open; the connect then stops at its
`clientStillConnected` check.

## Not done

The exit path (`pty-exit.ts`), the pane-mode watch's `display-message`, and the one-time tmux setup on
listen are unchanged.
