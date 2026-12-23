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

- The end has to be at or after the time the flag was set. A flag set since belongs to another turn.
- For Claude, a hook heard since the server started decides instead: the transcript can be behind it.
- Only what is shown is corrected, and an open dialog of that turn goes. No notification, no unread mark, no completion
  hook: the end may be hours old.
- Claude writes how many agents the turn left in the background. That count is set before the flag is cleared, since a
  session that is idle with nothing in the background can be ended.

## What stays

- Antigravity, Cursor and Copilot report through hooks alone here, so theirs is corrected at their next turn, as before.
- A session that nobody attaches to keeps its flag until somebody does.
- Shells left in the background are not in Claude's count.

## Tests

`turn-end.spec.ts` (the rule), `finished-while-down.spec.ts` (a real file and record), `codex-dialogs.spec.ts` (a real
rollout), `spawn-token-rotation.spec.ts` (asked on an attach only).
