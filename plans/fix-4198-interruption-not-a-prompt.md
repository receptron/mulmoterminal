# fix: an interruption record is not a prompt and opens no turn (#4198)

## Symptom

Claude Code writes `[Request interrupted by user]` (or `... for tool use]`) as a `user` record when
someone stops a turn. Every Claude reader took that record for a prompt:

- **Chat view / phone:** the record opened a turn of its own. On a long exchange the line budget then
  evicted the exchange it interrupted, and the page showed only the marker.
- **Latest prompt:** the session list and the last-exchange route showed the marker as what the
  user last asked.
- **Prompt list:** the transcript fallback listed the marker as a prompt.
- **Summariser:** the header-title summariser got the marker as a user turn, and the count of user
  turns went up by one.
- **Tool names:** the open turn's tool names were reset to empty, so the work phase forgot what the
  stopped turn ran.

## Cause

`turnOpeningPrompt` (`server/session/transcript/transcript.ts`) is the one rule all of these ask.
It treated any non-injected user text as a prompt, and the interruption record is one.

## Fix

`turnOpeningPrompt` returns null for a record `interruptionText` recognises (#4195: no
`promptSource`, one text block, one of the two forms) and leaves the boundary state as it is. Every
consumer inherits that; the view still renders the record, now as the last row of the turn it
stopped, where ChatView's `interrupted` and its "Stopped" label already look.

Three things follow from the record moving into the turn it stopped (review round 1):

- **Byte cap.** When the newest turn alone exceeds the wire cap, `clipTurn` cuts its rows from the
  end, which would drop the interruption row — the only thing that tells either client the turn
  stopped. A trailing interruption row is now kept whole and paid for first.
- **Summary sidecar.** It persists folded summary state beside large transcripts, so its version
  goes 4 to 5. Otherwise an old sidecar keeps counting the interruption.
- **Library index.** It stores conversation turns and counts, so `LIBRARY_SCHEMA_VERSION` goes 9
  to 10, which drops and rebuilds it.

The other persisted folds (timeline, title fields, cost, decisions, agent badges) do not ask this
rule.

Measured over the maintainer's transcripts, the interruption record carries the stopped prompt's
`promptId` in most cases. It is still not used to advance the boundary, because the record is not a
prompt whichever id it carries.

## Verification

- `test/server/session/transcript/interruption-turn.spec.ts` covers both forms and every reader:
  - the latest prompt, and the summary's prompt;
  - the prompt list;
  - the turns given to the summariser, and the count of user turns;
  - the open turn's tool names.

  It also checks the next prompt opens a turn as usual, and that the same words typed are still a
  prompt.
- `transcript-view.spec.ts` covers three things:
  - the record is not a boundary;
  - it folds into the turn it stopped;
  - a long stopped exchange stays on the page.
- Library fold: an interruption indexes no turn and adds no user turn; the same words typed still do.
- Byte cap: both marker forms survive at the end of a turn too big to send, and the view stays
  under the cap.
- Boundary state: an interruption carrying another id leaves the open id, and a mid-file window
  stays unknown.
- Mutations: removing the new line, advancing the boundary with `continuesTurn`, and dropping the
  byte-cap reservation each turn a spec red.
- The real reader over the maintainer's transcripts: no session's latest prompt is the marker.
