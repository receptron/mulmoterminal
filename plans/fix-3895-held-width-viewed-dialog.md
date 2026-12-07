# fix: a dialog in a viewed cell releases the held width too (#3895)

## Why

#3848 stopped holding a new width while a turn is blocked on a dialog, judged by
`blockedOnDialog(activity)` (`waiting` under the `Notification` label). In the cell the user is
looking at, `waiting` is never true while the dialog is open:

1. A dialog raised in a background cell, then the cell enlarged to answer it: the view frame calls
   `setWaiting(false)`, leaving `working: true, waiting: false, event: "Notification"`, which holds.
2. A dialog opening in a cell already enlarged: `activityHookEffects` drops a Notification for the
   viewed pane, so `waiting` is never raised.

So the case #3848 was for, enlarging a cell to answer the question, still showed the old width.

## The rule

`holdsWidth(activity, newestHookEvent)`: also not held while the newest hook event (`lastHookEvent`,
#3413) is `Notification`. That record is written for every hook whether or not the cell is viewed, and
moves on with the next hook after the answer, so the hold resumes once the turn continues. The record
label alone cannot say this: it stays `Notification` after the answer.

## Wiring

- `lifecycle.ts`: the flag-change edge reads `lastHookEvent` too; new `noteHookEventMoved(id, previous)`
  fires `onWidthHoldEnded` when a move of the newest hook ends the hold.
- `hook-routes.ts`: after recording a CHANGED newest event, calls the optional `noteHookEventMoved`.
- `app-routes.ts` / `index.ts`: wire it, and give `holdsWidth` the newest event.

Codex's rollout tail also writes `lastHookEvent`, but only turn boundaries, which never end a hold that
way; its dialog arrives through the hook route.

## Known limit

Any later hook moves the newest event off `Notification`. A background subagent's hook arriving while
the main dialog is still open therefore starts the hold again for later resizes (the width already
applied stays).

## Tests

- `held-width.spec.ts`: the newest-event input, including the record left after an answer.
- `lifecycle.spec.ts`: the edge from a hook move, no repeat when the raised dialog is then viewed, none
  outside a turn.
- `hook-newest-event.spec.ts`: moves are reported with the previous event for a viewed cell; a
  notification that does not move the event reports nothing.
