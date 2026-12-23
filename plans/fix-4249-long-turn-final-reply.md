# fix #4249: a turn over the reply's byte cap loses its end

## Symptom

A turn that renders to more than `TRANSCRIPT_MAX_BYTES` is shown from its start and stops part way:
the final reply is missing, and neither a reload nor an older page brings it back. No single result
has to be large; many ordinary tool calls in one turn are enough.

## Cause

`clipTurn` in `server/session/transcript/transcript-view.ts` spent the budget on rows from the first
one on. The line budget does not help, since the newest turn is never evicted.

## Fix

- The oldest tool rows are left out first, no more of them than needed. The prompt, everything said and
  the newest tool rows stay.
- One row stands where the first of them was, with their number in `omitted`
  (`common/transcriptView.ts`). The pane, the Library and the office chat draw it as a line of its own;
  its `text` says the same in English for a client that does not know the field, such as the phone.
- When what was said is too big by itself, it is cut from the start as before, but up to half the
  budget is held back for the last reply.

- Wherever speech is cut, a `clipped` row says so and the row counting the left-out tools stays.
- Leaving out old rows moves every block after them, so the chat names an opened run of tools by how
  much was said before it, not by its position. A clipped user row no longer retires a pending message:
  what is left of it may be all of another message.

## Alternatives

- Only reserving room for the last reply: smaller, but everything between is still lost.
- Paging inside a turn: nothing is lost, but the cursor names the start of a turn.

## Left out

The left-out rows cannot be opened from the pane.

A relay mark saved before the upgrade for such a turn no longer matches, since the turn's last reply is
now there. That relay sends the latest exchange only and says the mark was not found; the next is normal.
