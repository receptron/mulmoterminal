# fix: a sweep does not place a session closed while its answer was on the way (#4111)

## Problem

`adoptUnplacedSessions` (GridView) places every row of `/api/sessions/unplaced` this tab does not
hold. Its answer reflects the marks when the fetch was sent. If another tab adopts a session and
closes it before that answer is handled, the close notice (#4083) reaches this tab while it has no
cell for the session, so nothing is dropped or marked; the answer then places it, the cell connects,
and the server resumes the closed conversation. Reproduced in `GridViewSweepClose.spec.ts`.

## Rule

A session whose close notice arrives while a sweep is in flight is not placed from that sweep's
answer. The set is cleared when the next sweep starts: that sweep asks afresh, and a session the
server marks again later (a deliberate reopen, under a new id) is placed as before.

## Change

- `useCellCloseNotice` takes an optional `heard(sessionId)`, called for every close notice.
- `GridView.vue`: the sweep's in-flight flag becomes `sweepCloses`, a set that exists only while a
  sweep is out and collects the sessions `heard` names; the sweep skips its rows. A new sweep starts
  a new set, so nothing carries over.
- `test/src/components/GridViewSweepClose.spec.ts`: the race, a close before the sweep, and the set
  being forgotten after its sweep.

## Not covered

A session that ends on its own without a cell is the separate path of #3055.
