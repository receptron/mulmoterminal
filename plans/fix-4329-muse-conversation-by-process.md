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
- `server/session/spawn/agents/muse-starter.ts` says whether the process is the very one that was started for the session, and was
  running when the record was written: a process number is used again later. A Muse that this one runs as a command is another's.
  It says as well when it cannot be told now, and when the pane is gone.
- `server/agents/muse/muse-watch.ts` is the look. It goes on until it is cancelled, and takes the first session that its own Muse
  began; when that one is another's by then, it takes none. In doubt it takes nothing and looks again: while the processes cannot be
  told, while a log cannot be read, and while one does not name a process yet (for a few reads, as an old log never will).
- `spawn-muse.ts` lets it go on for a terminal that was lost while tmux holds the session, not after a close or a new terminal.
  Without its terminal each look asks for the agent's pane too, with one every so often, and it ends once that is gone. It asks
  the mapping again when it starts Muse: the look of the lost terminal may have found the conversation since the caller asked.

## Not changed

- A log that names no process (an older Muse), and Windows, where processes cannot be listed: as before, the only new session of
  the first seconds, and only while the terminal is open.
- A second session that the same Muse begins later: the mapping stays with the first.

## Given up

- A tmux session from before the agent's pane was marked is tied to nothing once its folder holds a log that names a process:
  whose that is cannot be told there. It was tied by time before, when it was prompted right after being opened again.
- In a folder where the log of an indexed session cannot be read, nothing is tied while that lasts. One that is gone does not count
  for long: Muse drops such a session from its index when it starts.
- A Muse behind a program of the user's own that stays its parent (`MUSE_BIN`) is not known as the session's: only what the pane
  itself runs is.
- Where a log names no process, the reads take a part of the first seconds: a conversation begun at their very end is not taken.

## Checks

Specs for each decision, each one broken in turn to see that a spec notices. The look was run against two real Muses in the same
directory, prompted in the other order and after the first seconds, and once more as after a restart of the server.
