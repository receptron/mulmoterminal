# Serve a slow git-status read again for a while (#3801, suggestion 1)

#3801: on a machine where starting git is slow, every cell's poll still read git every 10 s, and
each read added to the load that made it slow.

## Rule (`server/git/status-backoff.ts`, pure)

- A read quicker than `SLOW_READ_MS` (1 s) is never reused: a machine that is fine sees no change.
- A slower read is served again for `REUSE_FACTOR` (5) times as long as it took, at most
  `MAX_REUSE_MS` (60 s). A 2 s read is reused for 10 s (one poll); a 14 s read for 60 s.
- A forced read (`fresh`, the read after a turn ends) never reuses: it must see what the turn wrote.
- A read that "finished" after now (the clock went back) is not reused.

## Wiring

`gitStatus` remembers, per cwd, the last answer and how long it took, and checks the rule before
anything else — before the top-level lookup too, which is itself a git process. At most
`MAX_REMEMBERED_CWDS` cwds are remembered; the oldest goes first.

Reads are numbered in the order they start, and a read only replaces the remembered answer of one
that started before it. A forced read skips the coalescer, so a poll that started before a turn
ended can finish after the forced read that followed; without the order it would replace that
answer and be served for the whole window (Codex round 1 on #3812).

How long a read took is measured inside the shared run (the top-level lookup and the status read),
so a caller that joined a slow read near its end records the read's duration, not its own short wait
(Codex round 2).

The client already polls only while the cell is visible and skips a tick while a read is in flight
(`useGitStatus.ts`), so "skip cells not on screen" from the issue is already so.

## Not here

A global cap on concurrent git processes, an event-loop delay metric, polling off the input loop,
Windows process priority.
