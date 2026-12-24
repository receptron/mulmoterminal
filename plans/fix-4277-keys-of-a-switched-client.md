# Keys typed in a cell whose tmux client shows another session (#4277, item 1)

## Problem

A cell's terminal is a tmux client. The user can switch it to another session (tmux's session list, `switch-client`), and
what they type then goes there. The server counted those keys only for the session the cell belongs to. For the other one:

- the chat's Stop could empty, with its Ctrl-C, what had been typed since
- an answer to a question was typed from the first row, though the cursor had been moved
- a shared app's watch could paste into a draft that was being typed

Reproduced with a real tmux: after `switch-client`, what is written to the pty of the first session's client reaches the second.

## Change

- After the user's input to a tmux cell, tmux is asked which session that client shows (`server/session/pty/shown-session.ts`).
  Switching by hand takes keys too, so input is when it can have changed. A burst is one question.
- Keys typed while it shows another session count for that one as well: the count of what was typed, its time, and a Ctrl-C.
  Those typed before the answer are counted when it comes.
- The cell's own session is counted as before: the answer can be out of date for a moment, and counting too much only makes
  the host wait or refuse.
- An Enter is not taken for an answer to the other session's startup screen: it may have been the one that picked the session.
- A new client starts from its own session.

## Not covered

- Keys of the first moment after a switch are counted a little late, so an answer sent in that moment does not know of them.
- A client that is not a cell's (a tmux attached in another terminal), as before.
- Item 2 is done in #4263. Item 3 (a second server on the same home) is out of scope: the maintainer decided on #4053 that two
  servers sharing a home need not agree.
