# fix #4057: a resumed conversation must not report for a scheduled run that already lost its process

## Problem (verified by tracing the code)

A scheduled Claude run records its outcome from the session's first Stop hook
(`registerCompletionHook`, `reportsFrom: "stop-hook"`, no turn-ownership check for claude).

The window, on one server:

1. The run's tmux client is killed from outside (a SIGKILL under memory pressure), so the PTY exit
   is read as "keep" and the entry goes while the tmux session stays (`pty/pty-exit.ts`).
2. Claude inside then ends without a Stop. With no client, nothing reaps the session, so only the
   hourly sweep (`scheduled-run-ends.ts`) would file the run as failed.
3. Before that sweep, the user reopens the conversation. Its transcript is on disk, so it resolves
   to the same id with `--resume` (`session-resolve.ts`), and `spawnClaudePty` starts a new claude
   with the same hook settings (`x-mt-session: <id>`).
4. The new process's first Stop reaches the run's recorder and files it as a success. The sweep
   then skips it too, since the id has a live PTY again.

Another server evicting the session is the other way in; several servers writing one session at
once is out of scope by decision.

## Decision (on the issue)

Fix it, scoped to scheduled runs.

## Change

- `registerCompletionHook` takes `{ endsWithProcess }`. A scheduled worker sets it.
- `settleOnNewProcess(id)` files such a hook as failed. The hook is dropped before the first await,
  so the newcomer's Stop can never reach it.
- `spawnClaudePty` calls it when the spawn is NOT a reattach (`ptyWouldReattach`), the same probe
  that already decides the tool-group reset. A reattach is the run's own process and still reports.

## Known limits

- Only the claude spawn asks. A codex run already stops taking turn ends when its client dies
  (`retireRolloutHook`), and an agy run's turn must answer its seed (`antigravityRunOwnsTurn`).
- The reattach probe can be wrong if tmux ends between the probe and the spawn (the existing,
  documented window in `spawnEntry`). Then a run whose session just ended is filed as failed by
  the spawn rather than by the sweep, which is the same outcome.

## Tests

- spawn: a new process files the waiting run as failed before it is spawned; a reattach leaves it
  waiting and its Stop reports success; a hook without the flag is left alone.
- completion hooks: settle files as failed; drops before the report; ignores an unflagged hook;
  does nothing without a hook.
- scheduled chat: a run is filed as failed by a new process, not by that process's Stop.
- Mutations run, each red: no settle on spawn; settling on a reattach too; the scheduled run not
  setting the flag; settle ignoring the flag; dropping after the report; reporting success.
