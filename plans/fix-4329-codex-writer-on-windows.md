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

psmux runs no exit recorder, so the agent's own pane is not marked. A session without a terminal is looked at only when it
has a single pane. A session with a terminal goes by all its panes, as one from before the recorder does elsewhere.

`listProcessRows` and `listProcessDetails` stay without an answer on Windows: they are polled, and each listing would start a
PowerShell. A session without a terminal looks once a minute there for the same reason.

## Not covered

- codex through its shared background server, as elsewhere.
- A Windows that lets PowerShell compile no C# (Constrained Language Mode), or a codex whose program has another name: by
  time, as before.
- Of several panes, a codex that the user runs beside the cell's own counts as the session's.
- Muse and Antigravity on Windows.
