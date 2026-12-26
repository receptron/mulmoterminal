# feat: codex's conversation name on the cell header and the roster (#4367)

## Why

Several Codex cells in one directory are hard to tell apart. The resume list already shows the name
codex keeps (`/rename`, or one codex gives the thread itself); the cell header and the roster rows
did not, because the detail route answered "no name" for codex.

## What codex keeps

`$CODEX_HOME/session_index.jsonl`, one line per naming, the last one for a thread id wins. codex
names most interactive threads itself soon after they start, and nothing marks which names are its
own.

## Decisions

- **Either name is the session's name (`customTitle`)**, the user's call: the file cannot say which
  it is, and the resume list and Antigravity already work this way. So a Codex cell nobody renamed
  shows codex's own name where it used to show the latest prompt. The prompt moves to the header's
  tooltip and keeps its own line in the roster. A session note still wins.
- **Looked up by thread id**, through the session-to-rollout mapping and in the home of the login
  the session runs on, so a resumed session keeps its name.
- **A rename reaches an open cell without a turn.** The roster polls the detail route, but a cell
  re-reads it at the end of a turn, and `/rename` is none. The server compares the names of running
  Codex sessions every few seconds and publishes a change on a channel of its own
  (`session-name`): the `sessions` rows are read as attention state by every consumer. An unchanged
  index costs a `stat` per running session, and a changed one is parsed once for all of them.
  Every name is published again at a longer interval, so a cell that missed a message or read an
  in-between name comes right without a turn. Polling rather than `fs.watch`, for the reason in `codex-activity-watch.ts`.
- **Unreadable is not "no name"**: the field is left out, or nothing is published, and the name shown stays.
- The index cache is per home; a single slot would be re-read on every pass with two logins.

## Out of scope

- A conversation switched inside a running Codex: the session-to-thread mapping is written at spawn,
  resume and recovery, so the name follows it no sooner than the badges do.
- A cell on a remote host: the relay carries only that host's `sessions` rows, so its header takes a
  new name at the end of the next turn or on a reload.
- The phone's session list, which names a session from other sources.
