# A turn that ended while the server was down is no longer shown as working (#4230)

Part of #4224: the Overview counts the working sessions, so one that is not must not be among them.

`working` is kept over a restart, because a turn usually outlives it and its `Stop` hook clears the flag later. When the
turn ended while no server listened, that hook was lost and the session stayed "working" until its next turn.

## What decides now

The agent's own record of its turns, read once when the session is attached again:

| agent | record | the turn is over when |
|---|---|---|
| Codex | the rollout, whose skipped part was read already | its last boundary is an end |
| Claude | the end of the transcript | the last thing in the main conversation is the turn's end (`stop_hook_summary`, `turn_duration`) or an interruption |

- Only a flag that is still the restored one is corrected. The first word of the session ends that (a hook, attached or not, a
  turn told by the rollout, or the flag moving), and from then on nothing old can clear it. `restored-working.ts` holds
  which sessions those are and the time the file gave; `at` on the live record will not do, as it moves for other reasons.
- The end has to be at or after that time.
- Only what is shown is corrected, and an open dialog of that turn goes. No notification, no unread mark, no completion
  hook, and no sound in the browser: the end may be hours old, so it goes out under a label of its own (`EndedWhileDown`).
- Claude's transcript is looked up where the session was started, which a reconnect need not name. Such a reconnect keeps that
  directory on record too, so that a second restart still finds it.
- That directory is settled before the transcript is asked for, so that the conversation is resumed should tmux end meanwhile.
- A session whose hooks go to another server on the same home is left alone. Its next turn would not be heard of here.
- The conversation can be changed (`/clear`, `/resume`) while no server is there to be told. So Claude's own list of its running
  sessions is asked first: it has to say that this one is in the conversation whose transcript is read. It is read anew, not from what was kept for the names.
- Something asked after that end says that the session went on, so nothing is corrected. Nor is anything while a subagent's
  question is open: the end of the main turn does not close it, and the session waits for the user.
- A Codex record still being written behind an end can be the start of the next turn. The end waits until it is whole.
- Where the correction makes a session idle, it can be closed by itself once nobody looks at it. One that another server or a terminal of the user's is on is left until they have left; our own tmux client may have been switched away, so whose client it is counts, and one that cannot be told from another counts as somebody else's. So a session that two servers
  hold is ended by neither while both run.
- An idle session with nobody attached is ended after a while. A turn that starts within that time now takes the timer off, and
  one that was typed into within it is given the time again: a Codex turn is heard of only when its rollout is looked at.
- A session restored as waiting for an answer waits for none once that turn is over. A turn before it that is unread stays so.
- Claude writes how many agents the turn left in the background. That count is set before the flag is cleared, since a
  session that is idle with nothing in the background can be ended.

## What stays

- Antigravity, Cursor and Copilot report through hooks alone here, so theirs is corrected at their next turn, as before.
- A session that nobody attaches to keeps its flag until somebody does.
- Shells left in the background are not in Claude's count, and a count restored too high is not lowered.
- Any hook ends the restored state, also one that says nothing of the turn (a subagent's, a reminder that the prompt is idle).
- A last record too long to be read whole, or cut short by a crash, says nothing, so the flag stays.

## Tests

`turn-end.spec.ts` (the rule), `finished-while-down.spec.ts` (a real file and record), `codex-dialogs.spec.ts` (a real
rollout), `restored-working.spec.ts` (the file and what is heard before it is read), `spawn-token-rotation.spec.ts` (asked on an attach only).
