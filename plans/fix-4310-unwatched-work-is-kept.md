# Keep an implementer or a reviewer running while it waits (#4310)

## Problem

`armReapForDetached` ends a session no browser shows, from its activity: soon when it is idle, later when it
waits for the user. An implementer ends its turn to wait for its review round or for CI, and a reviewer to wait
for the next round. With the browser closed both are ended in the middle of their work, and so is one that has
asked the user something.

## Change

- `server/session/kept-for-work.ts`, `server/routes/issue-work-kept.ts`: whoever follows some work says which sessions are at it, and is asked each
  time a detached session's grace is over. One at work is given the grace again instead of being ended.
  - an implementer, for as long as `startIssueSession`'s table has it unfinished;
  - a reviewer MulmoTerminal started, for as long as its review loop stands and its author runs.
- Once the work is over the session is an ordinary detached one.

A mark put on the session (`pinSession`, as bot jobs use) was tried first. It has to be taken off on every way the
work can end: the author gone, the tmux client lost, the id used again. Asking needs none of that.

## Left out

- After a restart of the server the tables are empty. Nothing follows those sessions either; the saved queue
  (#4308) is what takes them up again.
- A reviewer the user named with `reviewer`, the dispatcher, and the cell a single issue is run from are the
  user's own cells. #4308 moves the dispatcher's list into the server.
