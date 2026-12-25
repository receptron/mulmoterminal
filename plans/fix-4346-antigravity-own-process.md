# A second Antigravity in a session is not the session's own (#4346)

## Problem

tmux hands a session's environment to every window and pane opened in it. An Antigravity that the user starts by hand
there has the session id and the port too, so its hook reports as the session's. Prompted first, its conversation was
bound to the session for good.

## Fix

- The session's environment says `MULMOTERMINAL_PROCESS=other`, and the exit recorder, which only the session's own
  agent is started under, gives that one process `agent` instead.
- The hook command sends the value in a header. The route binds no conversation from a hook that says `other`.
- A hook that says nothing binds as before: a session started before this change, and a terminal without tmux, where
  there is no second pane.
- Nothing but the recorder gives the value: neither the environment this server was started in (a cell), nor a variable
  that a folder reserves.
- A folder that cannot be written keeps the hook command as it was, which still reports the turns. Such an entry counts as
  working, so a scheduled run is not refused there and no conversation is chosen by time.

## Left as it is

- The second Antigravity's turns still move the working and finished marks. The issue is about the conversation.
- An Antigravity that the session's own agent starts inherits `agent`. Its hooks come during a turn of its parent, whose
  conversation is bound by then.
- The hook file is shared by every server that uses the folder. One from before this change writes its own command back,
  whose hooks say nothing.
- The hook file is not used on Windows, where there is no recorder either.
