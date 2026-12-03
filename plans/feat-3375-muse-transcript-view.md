# Muse: the conversation view (#3375)

## Goal

The phone's conversation page and the browser's Conversation pane read a muse session, as they do
the other six agents. Muse was the last agent in `UNREAD_SOURCES`; with this, that list is empty.

## Shape

The record shape is the one measured for the last-turn reader (`plans/feat-3368-muse-last-turn.md`,
muse 1.4.25). For the view:

- `started` opens a turn, stamped with the record's `recorded_at` (microseconds since the epoch).
- `assistant_message_committed` is a prose row — preambles included, as the other agents show them.
- `assistant_tool_calls_committed` is one call row per call (`name` + `args`).
- `tool_result_batch_committed` is one tool row per result (`text`).
- Every other event renders nothing. Most of a muse log is bookkeeping (task scheduling, model
  configuration with the full instructions, usage, reasoning traces); grok's "unknown shows as an
  unknown row" rule would bury the conversation here.
- Task records reuse the run id and event kinds, so the fold reads only `kind: "run"` payloads
  (`museRunEvent`, shared with the last-turn reader).

## Source

`museSource` locates the log through `museConversations` (key as fallback) and
`museSessionLogPathInCwd`, so a session from another project is not readable by naming its id. It is
last in `TRANSCRIPT_SOURCES` because its lookup is a sqlite query.

`TRANSCRIPT_READABLE_AGENTS` (the browser's copy) gains muse; a spec pins it to the server's wiring.

## Checked

`sessionTranscriptView` on the live session renders the three turns in the order the muse screen
showed them, with their times; the same id with another cwd answers `none`.
