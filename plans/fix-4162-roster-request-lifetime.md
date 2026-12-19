# fix #4162: roster detail requests outlive the cell that sent them

## Problem

`GridView.vue` keeps three per-cell caches for the cockpit roster (session detail, PR phase,
directory chrome). Each guards against out-of-order answers with a freshness number per key, and
the cleanup that retires a closed cell's entry walked the data map, not the number map:

- a key that had not answered yet kept its number through the cleanup, and one that never
  answers kept it for as long as the page stayed open;
- a key that had answered lost its number, so when it came back the numbering restarted, and an
  answer to a request sent before it left could carry a number the new requests reached. It was
  then applied as the newest. Reproduced in `GridView.spec.ts` ("across a cell leaving and coming
  back").

## Fix

`latestRequests()` in `rosterCache.ts`: one counter shared by every key and never restarted, so a
returning key never reuses a number; `retain(inUse)` retires the tracker's own keys, answered or
not. The three caches use it, and `forgetClosedCells` retains each tracker on the same key sets as
the data maps.

## Tests

- `rosterCache.spec.ts`: the tracker in both directions — newest wins, keys stay apart, an unknown
  key or number is never latest, retirement drops a never-answered key and keeps the rest, a
  returning key gets only numbers no earlier request of its own carried.
- `GridView.spec.ts`: the reproduction above, through the grid's own `session` and `cwd` events.

Not covered by a test: removing the `retain` calls in `GridView.vue`. With a counter that never
restarts, a retired key's number can no longer match anything, so what `retain` buys there is the
memory, which no test observes.
