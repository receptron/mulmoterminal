# Keep an implementer or a reviewer running while it waits (#4310)

## Problem

`armReapForDetached` ends a session no browser shows, from its activity: soon when it is idle, later when it
waits for the user. An implementer ends its turn to wait for its review round or for CI, and a reviewer to wait
for the next round. With the browser closed both are ended in the middle of their work, and so is one that has
asked the user something.

## Change

- `startIssueSession` and `requestReview` pin the session they start, as a bot job pins its own
  (`pinSession`). A pinned session is never ended for being detached.
- The timer asks again when it fires: a session pinned meanwhile is kept.
- The pin goes when the session is ended (`reap`), whoever ended it, so a later session under the same id is an
  ordinary one.

## Left out

- After a restart of the server nothing is pinned. Nothing follows those sessions either; the saved queue
  (#4308) is what takes them up again.
- A reviewer the user named with `reviewer` is the user's own cell, and stays an ordinary one.
- The dispatcher. #4308 moves its list into the server.
