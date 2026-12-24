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
  Switching by hand takes keys too, so input is when it can have changed. A cell has one question open at a time, asked after a
  short pause in the typing, or while it goes on once a longest wait has passed.
- What is typed while it shows another session counts for that one as well: how much was typed since a dialog opened, and when.
  It counts at once for the session last known, and for the one tmux then names, at the time it was typed. Being told of one
  key too many only makes the host wait or refuse.
- An answer refused for a key while its question is still on record is no longer called "already answered": the chat hid the question
  for that, and the key may only have picked the session. It says to answer in the terminal.
- A Ctrl-C counts as a key like any other, not as a Ctrl-C. After one the host takes the input box to be empty and sends without
  clearing it. The key may have gone to a popup over that session, and a draft would then be sent along.
- A key does not count for a dialog that opened after it was typed, nor against a Stop or an answer the host wrote after it.
- The other session need not have a terminal here: it can have lost its own client and still hold its dialog.
- The cell's own session is counted as before.
- An Enter is not taken for an answer to the other session's startup screen: it may have been the one that picked the session.
- A new client starts from its own session. When tmux does not answer, the cell counts as showing its own until the next key.

## Not covered

- Until tmux has answered, an answer sent from elsewhere does not know of the first keys after a switch. A visit that begins and ends
  before it is asked is not known of at all.
- The cell's own session is still counted for keys that went to the other, as before, a Ctrl-C included.
- A message sent to the other session within the moment after a Ctrl-C typed there may clear its box with a second one, which exits
  the agent, as before.
- Keys that switch the cell away again count for the session it showed. Pressed right after a Stop there, they keep the prompt it
  gave back in the input box, as anything typed in that session's own cell does.
- A dialog of the other session dismissed with keys from here stays on record until its next hook, as before. The screen may close one
  (`dismissedDialog.ts`) only after a write to that session, and these keys do not count as one there: the key may have been the one
  that picked the session.
- A permission prompt answered from the phone in the moment such a key is counted is still called no longer open. After a grant it stays
  on record for the whole call, so "typed into, and on record" mostly means answered there.
- A client that is not a cell's (a tmux attached in another terminal), as before.
- Item 2 is done in #4263. Item 3 (a second server on the same home) is out of scope: the maintainer decided on #4053 that two
  servers sharing a home need not agree.
