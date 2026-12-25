# Close a session from the phone (#4360)

## Now

The phone can start sessions but not end one, so what was started on the move piles up until someone is at the computer.

## Change

- Host command `closeTerminalSession` (`sessionId`): the same `endTmuxSession(…, "close")` as `POST /api/session/:id/close`,
  so the desktop's cell goes by the paths that route already has, including a cell that is not shown.
- It answers `ok` only once nothing of the session is left (`isGoneOnHost`), as the review loop's close does.
- A shell or launcher cell (`LauncherCell.vue`) leaves the page on `closedOnRequest`, which only `TerminalCell.vue` honoured:
  found by closing a shell cell in a running app. A program that ends by itself still keeps its output and Relaunch.
- receptron/mulmoserver: an × on each row of the terminal list, with a confirmation, shown when the host serves the command.

## Decisions

- One already gone answers `ok`, so a tap whose answer was lost can be repeated. Nothing is recorded for it, so an id that
  names nothing leaves no trace in the log of closed sessions.
- The command carries a short `expiresAt`, set by the phone, and the channel throws a late one away: a close done long after
  it was confirmed could hit work started since. The host looks at it again right before the end, for a computer that slept in between.
- A session still at work is not refused by the host: the grid's close button does not either. The phone's confirmation says
  that the work stops.
- A worktree is kept. Removing one can discard work, and the check for that is the desktop's dialog.

## Not changed

- MulmoClaude: its host has no list of terminal sessions, so the phone shows none to close there.
- Closing several at once.
