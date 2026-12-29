# feat: mark a running session that has gone quiet (#4387, item 6)

## Decisions

- **What counts as a report**: any hook of the session, and any record codex adds to its rollout. Not terminal output: an
  agent's spinner writes for as long as it waits.
- **Every agent that can read as running reports one of the two.** Grok and muse report neither and never read as
  running, so there is nothing to mark. A shell or launcher reads as working while it is open and never reports, so it is
  left out by name (`isAgent`).
- **The server says silence, the browser decides the mark**: the `quiet` frame ignores the status, and `hasGoneQuiet` shows
  the mark only on a session that reads as running. A report is told at once rather than on the next tick, or a turn
  started after a long idle would show the mark for a moment.
- **Counted from when the server first saw the session**, since a restart forgets when it last reported.
- **A hint**: an hourglass without a colour or motion of its own, and words that name the harmless reason too. Background work alone
  counts as running and can be marked.

## Not covered

- Item 5 of #4387. The folded roster has no room for the mark, so it says it in the item's words.
