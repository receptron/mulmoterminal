# feat: mark a running session that has gone quiet (#4387, item 6)

## Decisions

- **What counts as a report**: any hook of the session, and any record codex adds to its rollout. Not terminal output: an
  agent's spinner writes for as long as it waits.
- **Every agent that can read as running reports one of the two.** Grok and muse report neither and never read as
  running, so there is nothing to mark. A shell or launcher reads as working while it is open and never reports, so it is
  left out by name (`isAgent`).
- **Only a session that reads as running is called quiet**, by the server as well as by `hasGoneQuiet` in the browser. The
  status reaches the browser by another connection than the `quiet` frame, so silence said of an idle session could
  still be there when its next turn starts. The count goes on while it is idle or its terminal is lost;
  nothing reads codex's rollout then, so the file's own time says when it last grew.
- **A hook counts as it arrives**, before anything it sets off, and also for a session with no terminal here.
- **Counted from when the server first saw the session**, since a restart of the server forgets when it last reported,
  and afresh when the session's program is started anew.
- **A hint**: an hourglass without a colour or motion of its own, and words that name the harmless reason too. Background work alone
  counts as running and can be marked.

## Not covered

- Item 5 of #4387. The folded roster has no room for the mark, so it says it in the item's words.
