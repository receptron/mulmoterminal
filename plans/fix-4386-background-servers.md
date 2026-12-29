# fix: a background server is not work being waited for (#4386)

## Problem

Every running entry of a Stop's `background_tasks` is treated as work the user waits for.

1. Claude Code sends `Notification` / `idle_prompt` about a minute after a Stop even while tasks run, so a cell whose review
   is still running turns to "needs input".
2. A dev server never ends, so its cell never says "done".

(1) hides (2): the false nudge is all that calls the user back to a cell with a server. They ship together.

## Measured (Claude Code 2.1.358, macOS)

- `idle_prompt` carries no `background_tasks`: the decision has to come from what the Stop said.
- A shell task's processes write to `…/tasks/<id>.output`, where `<id>` is the entry's `id` in the hook. So a task is matched to
  its processes exactly, without its command text. The shell that wraps the command holds the file too, so a command that sends its own
  output elsewhere is still found, as a child of that shell.
- The `claude` process listens on a TCP port itself. Looking at the session's whole process tree would call every cell a server.

## Design

- The Stop is applied at once, as before: "working in the background". What it left running is looked at afterwards, so a prompt
  that arrives meanwhile is never overtaken by the Stop before it. Looked at right away, a few more times for a server slow to start, and
  at the idle nudge. The next turn, or the end of the session, drops it.
- A shell task with a process that listens on a TCP port is a server. When only servers are left the turn is finished: done, sound, push.
- The idle nudge over what the last turn left: a turn runs, work is known to run, or the user was told already -> nothing. Otherwise -> done. That includes "cannot
  tell" (Windows has no `lsof`; the layout above may change): called early rather than never.
- `background` counts what is waited for, and is what the UI and the overview show as busy. `unawaited` counts what runs on with nobody
  waiting: servers, and what the nudge gave up on. The split is made once nothing is waited for; until then `background` is the total.
- Both are persisted, and the grace of a detached session does not end one with either, marked done or not. The exception is a dialog that is on record
  as open and that nobody answers (#541); the row's label is not asked, since it outlives the dialog. Each dialog has a grace of its own. A new process under the same id starts from none. The user's own `sessionIdleReapDays` sweep is as before: it ends what nobody
  has attached to for days. So is the retention of scheduled sessions.
- `resultPending` says that the end of the turn is still to be told. A Stop that left something waited for sets it. The next turn, a
  move to another conversation (`/clear`, `/resume`) and the telling itself clear it. It is persisted, so nothing has to be inferred
  after a server restart. Without it, or with a dialog open, a turn is settled without a mark, a sound or a push.
- The beep: a cell being watched raises no attention flag, so the drop of the background count is what ends the turn there.

## Accepted

- A test run that opens a port for a moment can read as done early. The turn that reports its result says done again.
- A server that opens its port after the last timed look keeps its cell working until the next turn. Polling for ever was not worth it.
- After a server restart what the Stop left is not known, subagents included, so the idle nudge reads as "cannot tell".
- A turn that was left running by the version before this one has no `resultPending`: its cell goes idle at the nudge, once.

## Not here

- A "server running" mark on the cell. Marking a task by hand, or by command pattern.
