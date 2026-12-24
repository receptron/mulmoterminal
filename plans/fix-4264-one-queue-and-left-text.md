# The phone types in the host's queue, and nothing is added by itself to text that was left in the box (#4264)

Part of #4224, derived from #4228.

## The phone's queue

Everything the host types into a session waits in one queue per session, so that a paste and its Enter are not split by another
sender. The phone's sender had a queue of its own. Its text could come between the chat's paste and Enter, and go out as one
message with it, or empty the box the chat had just filled.

The phone types with the chat's sender now (`usersSender` in `session-input.ts`): the same queue, the same rule for emptying the
box, the same submit key. It adds only the pane it shows (`writeToPaneInFront`). Its box is therefore emptied once per turn and
only when the newest hook says that it is free, as the chat's is.

## Text left in the box

From a paste until its Enter is confirmed, the box holds text of the host's (`left-in-box.ts`). It holds none any more once

- the Enter was confirmed, or the chat's Stop emptied the box,
- the session was ended, and tmux confirmed that,
- five minutes have gone by. Then it is a forgotten draft, like one the user left.

A tmux that does not answer in time looks like a new start while the old box is still there, so a start does not end it.
A key of the user's and a prompt the agent reports do not end it either. The key may have gone to a pane beside the agent's, and the
prompt may be the message before. Taking either for the end would send the text along with the next line; not taking it costs a
wait of five minutes at most, which is not counted against the attempts a line of the host's has.

What the host sends by itself waits meanwhile: a review's result, a notice that a session waits, an implementer's end, a change
in a watched app. What somebody is waiting for goes through as before, since they were told to look: the chat, the board, the
phone, an agent's `sendToSession` and `requestReview`.

A message is for the agent that was there when it was accepted. One that took its place while the message waited in the queue
does not get it. What the host sends by itself is then offered again, with every check made anew: the same id is the same
conversation, resumed (#4263).

## Not covered

- An issue typed into the box of a session that is just starting is written directly, as before.
- The answers to dialogs and the user's own keys are not in the queue.
- A paste into the user's own pane, from the phone, is not in the agent's box and is not counted.
- What is left in the box is known to the running server only, so a restart of the server forgets it.
- The phone's text goes to the pane that is current when it is typed, not to the one its screen showed.
- An `Enter` that tmux took and the agent did not is counted as sent.

## Tests

`left-in-box.spec.ts` (what ends it), `deliverWhenFree.spec.ts` (how long the host waits), `chat-send-after-ctrl-c.spec.ts` (each sender and Stop), `hostBindings.spec.ts` (the phone and
the chat at the same time), `sharedAppWatch.spec.ts` and `waitsOnDialog.spec.ts` (what waits).
