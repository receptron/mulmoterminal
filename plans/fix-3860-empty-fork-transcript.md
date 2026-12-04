# fix: keep reading the pre-fork conversation until the fork has one (#3860)

## Problem

#3538 made a SessionStart `fork` (← moves the conversation to the background) re-point the cell's
mark at the forked id the moment it arrives. The forked transcript does not hold the conversation
yet at that moment: it is two metadata lines (`ai-title`, `agent-name`). The activity timeline,
conversation pane, header reply and the restart's `--resume` all read it, so they show nothing until
the fork takes a turn — and if it never does, a restart resumes the empty fork.

## What Claude Code writes (checked on this machine)

A fork that took a turn starts with the same metadata lines, then a copy of the pre-fork history
(the old transcript's first user `uuid` is in it), then the new turns. So the fork is empty only
until its first turn, and following it after that is right.

## Fix

Decide at read time, from the forked file itself.

- The mark records `forkedFrom`: the transcript the cell was reading when the fork arrived
  (`transcriptIdOf` at that moment — our own id, or an earlier `/clear`/`/resume` successor). Persisted
  with the mark, shape-checked like `claudeId`.
- `currentTranscriptId()` (pure) returns `forkedFrom` while the successor has no conversation record.
  The check is injected and lazy, so a mark with no `forkedFrom` never touches the disk.
- The check (`fork-conversation.ts` pure, `fork-conversation-read.ts` IO) reads a bounded head of the
  forked transcript and looks for a complete `user`/`assistant` line. A head that fills the window
  counts as a conversation (the empty fork is a few hundred bytes). A yes is cached per file: a
  transcript never loses its conversation, so after the first turn nothing is read again.
- The restart (`ws-routes.ts`) resumes `transcriptIdOf()` instead of the raw successor, so it reopens
  the pre-fork conversation while the fork is empty.
- The prompts pane reads the id hooks last reported; the fork's SessionStart set it to the forked
  id. While that id is the pending fork, it reads `forkedFrom` instead (pure `promptHistoryId()`).
- A `/resume` back to `forkedFrom` (what the restart above issues) is a new move, `unfollow`: the
  mark goes back to `forkedFrom` and keeps its boundary, instead of re-marking with a new boundary
  and blanking the header. When `forkedFrom` is our own id, the existing `unmark` already applies.

## Out of scope

- The prompts pane after the fork has taken a turn (pre-fork prompts filed under the old id) — the
  #3538 behaviour, unchanged.
- The `bg-spare` `startup` hook (noted in the #3538 plan).
