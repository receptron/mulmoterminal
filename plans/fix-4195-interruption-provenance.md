# fix #4195: decide an interruption by what wrote the record, not by its text

## Symptom

In the chat view, a message typed as exactly `[Request interrupted by user]` (or the `... for tool
use]` form) is drawn as "Stopped" instead of as the message, and while it is the newest row the
session reads as idle, so the Stop button disappears. #4193 narrowed the match from a prefix to the
whole line, which left exactly this case, now reachable on both the ordinary prompt and the
mid-turn (`queued_command`) path.

## Cause

`src/components/ChatView.vue` matched row TEXT. The host knows which record Claude Code wrote, but
`common/transcriptView.ts` had no field to say it, so the client could only guess.

## Fix

- `common/transcriptView.ts`: `TranscriptRow.interruption?: boolean`, set by the host.
- `server/session/transcript/interruption-record.ts` (pure): `interruptionText(record)` is the marker
  when the record is a `user` record with no `promptSource` whose content is a list of exactly ONE
  text block saying one of the two forms Claude Code writes (`[Request interrupted by user]`, `...
  for tool use]`). Measured over every record carrying the marker in the maintainer's transcripts:
  all of Claude Code's interruption records have that shape (both texts, sidechain or not). A
  submitted prompt carries `promptSource` — and SDK prompts DO use the one-text-block list, so the
  shape alone was not enough (review round 1); a typed prompt is a plain string or a list with an
  image; a mid-turn message is an attachment.
- `chatPending.ts` does not name a marked row, so an interruption never answers a pending message
  typed in the same words.
- `renderRecord` emits that record as `{ kind: "user", text, interruption: true }`.
- ChatView trusts the mark: `isInterruption = row.interruption === true`.
- Other agents: no reader sets the mark, since no other agent writes such a record. ChatView is
  offered for Claude cells only.

## Verification

- `test/server/session/transcript/interruption-record.spec.ts`: both forms read; the typed string,
  near-misses, extra or non-text blocks, other record types and the queued attachment all read as null.
- `transcript-view.spec.ts`: the real record is marked, the same words typed as a prompt or mid-turn
  are not, and the mark survives the fold beside an unmarked typed copy.
- `ChatView.spec.ts`: an exact typed marker stays a message and keeps the turn running.
- The real reader over the real transcripts: every marker row comes from Claude Code's record and is
  marked, and no other row is.
- Mutations (text match in ChatView, any block count, any record type, prefix match, reader drops the
  mark) each turn a spec red.

## Known limits

- A ChatView connected to an OLDER remote host (one without this field) no longer recognises an
  interruption from the transcript. The "Stopped" label is not drawn, and after a Stop pressed in the
  view, once the unmarked interruption record arrives (it opens a turn with a later time), the view
  forgets the press and shows the turn as running again until the next status change or send. Any
  way to recognise an unmarked interruption has to read its text, which is this bug.
- The interruption record opens a turn of its own, as every non-meta user record does, so on a long
  exchange the line budget can evict the exchange it interrupted. Unchanged from before; the turn
  boundary is shared by several readers and is a separate change.
