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
- `spawnClaudePty` calls it when the spawn did NOT reattach, going by what `ptySpawn` itself reports
  (`reattached`), not by the earlier probe that decides the tool-group reset: the session can end,
  or appear, between the two. It is called right after the spawn returns, before control goes back
  to the event loop, so no Stop from the new process can arrive first. A spawn that throws files
  nothing. A reattach is the run's own process and still reports.

## Known limits

- Only the claude spawn asks. A codex run already stops taking turn ends when its client dies
  (`retireRolloutHook`), and an agy run's turn must answer its seed (`antigravityRunOwnsTurn`).
- `ptySpawn` decides with `tmuxHasSession`, which reads a tmux that cannot answer (a timeout) as
  "no session". If that happens while the run's process is alive, `new-session -A` attaches to it,
  the spawn reports a new process, and the run is filed as failed though it may still succeed. The
  error goes toward a false failure, never a false success.
- `new-session -A` itself runs after that probe. If the session ends in between, tmux creates a new
  process that the spawn reports as a reattach, and that process can report the run's outcome. The
  window is the time between one tmux call and the next.

## Tests

- spawn: a resume of the transcript in a new process, and a new process without one, file the
  waiting run as failed before any Stop; a reattach leaves it waiting; when the probe and the spawn
  disagree, the spawn's answer decides, both ways; a failed spawn files nothing; the run's own
  first spawn, followed by its registration, still reports; a hook without the flag is left alone.
- completion hooks: settle files as failed; drops before the report; ignores an unflagged hook;
  does nothing without a hook.
- scheduled chat: a run is filed as failed by a new process, not by that process's Stop.
- Mutations run, each red: no settle on spawn; settling on a reattach too; settling only without a
  transcript; deciding by the earlier probe; the scheduled run not setting the flag; settle ignoring
  the flag; dropping after the report; reporting success.
