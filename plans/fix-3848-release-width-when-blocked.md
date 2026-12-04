# fix: a turn stopped on a dialog gets its held width at once (#3848)

## Why

#2943 holds a cell's new width while the agent is in a turn, so a mid-reply SIGWINCH does not add
one more copy of the screen to the tmux history. A turn stopped on AskUserQuestion or a permission
dialog is still "working", so enlarging the cell to answer it left the pane at the old width: the
choices the user has to read showed cut, wrapped at the left half, or overlapping, until the turn
ended — which is after the answer.

Chosen with the maintainer: only the dialog case (request 1 of the issue). A time limit or a manual
"apply width" button for long turns (request 2) is left for a separate issue.

## The rule

`holdsWidth(activity)` in `server/session/pty/held-width.ts` (pure): a new width is held only when
the session is working AND not blocked on a dialog. Blocked is `blockedOnDialog(activity)` in
`activity-transition.ts`: `waiting` under the dialog label (`DIALOG_EVENT`), the same split the UI's
`activityStatus` makes. A `waiting` under any other label (an unread mark carried into the next
turn) is not a dialog, and the width stays held.

## Wiring

- `pty-connection.ts`: the connection dep `working` becomes `holdsWidth`, so a resize frame that
  arrives while a dialog is open goes at once.
- `lifecycle.ts`: `onTurnEnded` becomes `onWidthHoldEnded`, fired on the edge where `holdsWidth`
  goes from true to false. That is the turn's end (as before) or a dialog opening mid-turn, so a
  width held before the dialog is applied the moment it opens. When the turn resumes after the
  answer, the hold starts again; its end fires once more.
- `index.ts`: wires both to the same `holdsWidth` and `releaseHeldWidth`.

## Trade-off

Opening a dialog with a held width costs one width change (one more copy in the history). Reading
the dialog correctly is worth more than that copy.

## Tests

- `held-width.spec.ts`: `holdsWidth` over working / idle / dialog / unread-mark / unlabelled waits.
- `lifecycle.spec.ts`: the edge fires at a turn's end, at a dialog mid-turn (and not again at the
  end), again after a resumed turn ends, and not for an unread mark.
