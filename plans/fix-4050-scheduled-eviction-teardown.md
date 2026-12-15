# fix: file a scheduled run whose client died before eviction (#4050)

## Problem

A scheduled run (claude, codex or antigravity) whose turn end is never heard is filed as failed by
its session's teardown, which `reap` (`server/session/lifecycle.ts`) fires. One sequence skipped it:

1. The run's tmux client dies while the tmux session lives on. `applyPtyExit("keep")` deletes the PTY
   entry; a codex recorder was deleted with it (`retireRolloutHook`).
2. The scheduled-session registry later evicts the session, here or on another server sharing the
   workspace. `reap` returns at once with no entry, and the registry kills tmux directly.
3. Nothing fires the teardown, so the run has no recorded outcome and a claude or agy recorder stays in
   memory.

## Change

- The server keeps the scheduled runs it started that have no outcome yet
  (`server/session/scheduled/scheduled-sessions-boot.ts`). After every sweep (the registry's new
  `afterSweep`), it files as failed each one whose session is CONFIRMED gone: no live PTY entry, and
  tmux answered and does not hold it (`scheduledRunsWithSessionGone`,
  `server/session/scheduled/scheduled-run-ends.ts`). The hook is one-shot, so a run a Stop or `reap`
  already filed is untouched.
  - Not at the moment of eviction: a kill tmux refused leaves the session running, and a tmux that
    failed to answer says nothing about it. This is the clientless path only: a session that still has
    its PTY entry is torn down by `reap`, which fires the teardown whatever the kill answered, as before. Filing either would record a working run as failed, and
    the one-shot hook would then refuse its real Stop.
  - It also covers a session another server sharing the workspace evicted, which removes the shared
    registry entry this server would otherwise have looked at. That run is filed at this server's next
    sweep (the periodic one, or the one a new registration runs).
  - tmux is asked with the async `list-sessions` (`tmuxHeldSessionIdsAsync`), only when some run has no
    live PTY entry. Only runs clientless before asking are candidates, because the answer may predate a
    run started meanwhile. A candidate that regained its client or was filed meanwhile is left alone.
    The check runs inside the registry's sweep queue.
  - The sweep waits for every eviction to settle (`Promise.allSettled`) and then always runs the check,
    so one entry that cannot be removed neither stops the other evictions nor the filing.
  - Only scheduled runs. Feed workers, background chats and blueprint steps register recorders too,
    but a blueprint ends some sessions itself without `reap`, and filing those is a separate decision.
- The registry keeps the entry of a session whose kill tmux refused, so a later sweep retries it, where
  it used to drop it and leave the session running unregistered.
- `retireRolloutHook` no longer deletes a codex recorder. It stops taking turn ends (so a turn typed
  after a reconnect is still not taken for the run) and keeps the teardown.

## Behaviour change to note

A codex run whose client died is now filed as failed once its session is gone, where it used to be not
filed at all, even if it finished after a reconnect: its tail is gone, so its end cannot be heard. A
claude or agy run whose client died still reports success through its Stop hook, which does not depend
on the client. The recorder is process-local, so a restart in between still loses the run.

## Not changed

- A session another server evicted is filed at this server's next sweep. Until then, a Claude
  conversation the user resumes from its transcript under the same id can post a Stop the run's recorder
  takes as success (review round 3). Before this PR the window had no end, since nothing ever filed such
  a run; the attribution itself is tracked separately.

- `tmuxHasSession` reads an unanswered probe as absent, so eviction can still drop the registry entry
  of a session tmux failed to report (review round 2, pre-existing). Its run is not misfiled: the later
  `list-sessions` answer still lists it.

- Feeds: two outcome callbacks for one collection can race on the feeds state file (review round 1).
  This PR adds no feeds callback, so that stays with the existing `reap` path, not here.

## Tests

- `scheduledRunsWithSessionGone`: confirmed gone is filed; still held, tmux unanswered, or a live PTY
  entry is not; tmux is not asked when nothing is clientless.
- Registry: `afterSweep` runs after the evictions; a refused kill keeps the entry until a kill succeeds.
- Boot: for claude, codex and antigravity, client loss then a confirmed-gone session files the run once
  as failed; a still-held session, an unanswered tmux, or a live client files nothing; an already-filed
  run is left alone and no longer asked about.
- Completion hooks: a retired codex recorder takes only the teardown; an antigravity recorder is not
  retired; a teardown arriving while a Stop is still recording is not a second answer.
- PTY exit: after a client loss, the codex recorder still takes the teardown.
