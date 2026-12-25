# A Muse session's conversation is told by the process that writes it (#4329, #4345)

## Problem

Muse makes its own session id and writes every session of the machine to one index. A session here looked for a new row in its
directory, for the first seconds after the start only. But Muse writes the row with the first prompt, so:

- a session prompted later than that was never tied to its conversation;
- neither was one whose terminal was lost before (#4329);
- a Muse started outside in the same directory could be the only new one, and was taken for the session's own (#4345).

## What Muse shows

Near the top of a session's log, Muse writes which process it is (`route_facts`: `pid`, its tmux pane) and when. A resume adds
another such record further down. Tried with the real Muse in its `echo` mode, in a scratch home: the process is the one of the
pane, with two in the same directory as well.

## Change

- `server/agents/muse/muse-start.ts` reads that first record from the head of a log.
- `server/session/spawn/agents/muse-starter.ts` says whether the process is under the session's own terminal and was running when
  the record was written: a process number is used again later.
- `watchForMuseSession` goes on until it is cancelled, and takes the first session that its own Muse began. Another's is asked
  about once, and the processes are listed only when there is a session that has not been asked about.
- `spawn-muse.ts` lets it go on for a terminal that was lost while tmux holds the session, not after a close or a new terminal.
- `agentRoots` moved out of `codex-rollout-writer.ts` unchanged, as both ask it.

## Not changed

- A log that names no process (an older Muse), and Windows, where processes cannot be listed: as before, the only new session of
  the first seconds, and only while the terminal is open.
- A second session that the same Muse begins later: the mapping stays with the first.

## Checks

Specs for each decision, each one broken in turn to see that a spec notices. The look was run against two real Muses in the same
directory, prompted in the other order and after the first seconds, and once more as after a restart of the server.
