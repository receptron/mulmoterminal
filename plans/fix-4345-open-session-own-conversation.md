# An idle codex session takes no other codex's conversation (#4345)

## Problem

codex writes its conversation file with its first turn, so a session watches for a new file in its folder. A session that
was never prompted has none, and a codex started outside MulmoTerminal in the same folder makes the only new one. It was
claimed and saved as the session's.

## Fix

codex keeps the file open for as long as it runs. When the watch has chosen a file, it asks once which process has it open
for writing (`codex-rollout-writer.ts`). A file that is written by a process outside the session's own agent is passed
over, and the watch goes on. Nothing is claimed while the answer is awaited, so the session that the file belongs to can
take it meanwhile.

It is passed over only when that is known. The file is taken by time, as before, when:

- a process that writes it cannot be named: no `lsof` (Windows), or one of them has already ended;
- codex's shared background server writes it, which does so for the session's own codex too;
- tmux or the process list does not answer.

A session without a pane marked as its agent's (started before the exit recorder) counts every pane of the session as its
own, and a terminal without tmux its own process.

## Not covered

- Antigravity where its hooks do not run (Windows, or a hooks file it rejects). Elsewhere it is not chosen by time.
- Muse, which looks for a few seconds after its start only.
