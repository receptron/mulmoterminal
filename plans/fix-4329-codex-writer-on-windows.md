# A codex cell on Windows knows its conversation by the process that writes it (#4329, #4345)

## Problem

Which conversation is a codex cell's is told by the process that has the conversation's file open. That was asked of `lsof`
and `ps`, which Windows does not have, so there:

- a session that lost its terminal before its conversation was known was never tied to it;
- a session opened again without a known conversation was tied only to one that appeared later;
- a codex started outside MulmoTerminal in the same folder could have its conversation taken for the cell's.

## Fix

The Restart Manager, a part of Windows, names the processes that use a file. Measured on a Windows runner with real codexes
under psmux: it names the codex of each conversation, idle ones included, and nobody once that codex has ended.

- `windows-open-files.ts` asks it through Windows PowerShell. It answers for a file, not for a process, so "what has this
  session open" becomes "which of the rollouts is open in one of this session's processes". All rollouts are asked about in
  one question and narrowed down by halves.
- It does not say who only reads. Only a process whose program is named `codex…` counts, so this server, which reads the
  conversations, does not.
- `windows-process-list.ts` lists the processes with parent and command line. Windows keeps the number of a parent that has
  ended and gives it to a later process, so a parent that is younger than its child is not taken for one.
- The rules (one rollout or none, never one of another cell, another's only when that is known) are the same as elsewhere.

psmux runs no exit recorder, so the agent's own pane is not marked. But each psmux session has a server of its own, whose
first pane is always `%1`, and that number is not given again (seen on psmux 3.3.8 and 3.4.0, through a split, a second
window, a swap and the end of the first pane). That pane is the one the session was created with, so it alone is asked, with
and without a terminal: a codex that the user runs beside the cell's own is another's.

The two questions are asked one after the other, and Windows soon gives a number again. A process counts only when it started
before the first of them, so one that got the number of a process seen earlier does not.
The pane's own process has to be there still, and a parent that is not listed is none: without that, a process of an earlier
owner of the number would pass for the pane's child. A process whose start is unknown is
left out with all below it, so only those are listed whose descent is certain.

For a session that is opened again or has lost its terminal, only what the pane reaches through `cmd` and `node` counts, which
is how an installed codex is started. Whatever else is on the way may be the agent itself, under any name, and a `codex exec`
that the agent starts writes a conversation of its own.

When a codex outside the session has the file open too, nothing is answered: which of the two only reads is not known.

Those questions take a second or two, in which the codex that wrote a rollout can end, and its cell with it. So a new rollout
is another's too when the session's own codex has run all along and does not have it open, whether its writer has gone or
nobody has it open: codex keeps its rollout open. So is each one for a
session whose codex has ended while the user has another pane open in it. Where the session's own codex cannot be named, time
decides, as before: a session that cannot tell takes the rollout, but only after all that asked about it earlier are done. One
that knows it for its own takes it at once, and keeps it when its terminal is lost: the search for a lost terminal, or a reattach,
of that session alone finds it then. One that a session asked about and went before it took it may have been that session's,
so nobody takes it by timing.

psmux asks the server of each session for its panes and leaves out, without a word, one that is slow to answer. So for a session
that lost its terminal, one that is missing from the list has ended only when `has-session` does not find it either.

`listProcessRows` and `listProcessDetails` stay without an answer on Windows: they are polled, and each listing would start a
PowerShell. A session without a terminal looks once a minute there for the same reason.

## Not covered

- codex through its shared background server, as elsewhere.
- A Windows that lets PowerShell compile no C# (Constrained Language Mode), a codex whose program has another name, or one that
  is started through a program other than `cmd` and `node`: by time, as before.
- A batch file of the user's own as `CODEX_BIN` that runs `codex exec` before the interactive codex: a session recovered during
  that command is tied to its conversation, as elsewhere. That a conversation began with `exec` does not refuse it, since a
  person can resume such a one.
- A codex folder on a network share or a drive mapped to one: whether Windows names who uses a file there is not known. By
  time, as before.
- Muse and Antigravity on Windows.
