# fix: file a scheduled run whose client died before eviction (#4050)

## Problem

A scheduled run (claude, codex or antigravity) whose turn end is never heard is filed as failed by
its session's teardown, which `reap` (`server/session/lifecycle.ts`) fires. One sequence skipped it:

1. The run's tmux client dies while the tmux session lives on. `applyPtyExit("keep")` deletes the PTY
   entry; a codex recorder was deleted with it (`retireRolloutHook`).
2. The scheduled-session registry later evicts the session. `reap` returns at once with no entry, and
   the registry kills tmux directly.
3. Nothing fires the teardown, so the run has no recorded outcome and a claude or agy recorder stays in
   memory.

## Change

- The registry's eviction calls a new `endRun(id)` after `reapSession` and the tmux kill
  (`server/session/scheduled/scheduled-sessions.ts`). The server binds it to `endScheduledRun`, which
  fires the one-shot teardown outcome (`server/session/scheduled/scheduled-sessions-boot.ts`). A run
  that `reap` or a Stop already filed is unaffected, because the hook is one-shot.
- `retireRolloutHook` no longer deletes a codex recorder. It stops taking turn ends (so a turn typed
  after a reconnect is still not taken for the run) and keeps the teardown, so the codex run is filed as
  failed when its session goes, instead of never.

## Behaviour change to note

A codex run whose client died is now filed as failed at teardown, where it used to be not filed at
all, even if it finished after a reconnect: its tail is gone, so its end cannot be heard. This matches
how an unheard end is filed for every other case. A claude or agy run whose client died still reports
success through its Stop hook, which does not depend on the client.

## Tests

- Registry: an evicted session is reaped, killed, then ended, in that order; a spared one is not ended.
- Boot: for claude, codex and antigravity, client loss then eviction files the run as failed once, with
  the registry bound to `endScheduledRun`; an already-filed run is left as it was.
- Completion hooks: a retired codex recorder takes no rollout or Stop end, and takes the teardown.
- Mutations (eviction without `endRun`, `endRun` before the kill, a no-op binding, success or a
  non-teardown source, retirement deleting again, doing nothing, or hitting every agent) each fail a
  spec.
