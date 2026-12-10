# Keep a reaped idle session's change time on disk (#3953)

## Problem

#3846 started persisting idle sessions with their change time (`at`), so a grid ordered by it
comes back in the same order after a restart. Before that change, the merge into
`activity-state.json` did not have to tell these cases apart:

1. Teardown (an idle reap, or ptys exiting on shutdown) deletes an idle session's record from
   `activity` (`lifecycle.ts`, `shouldForgetActivity`). The id stays in `ownedActivityIds`.
2. Any other session's flag change runs `persistActivityState`.
3. `mergeOwnedActivity` removed every owned id missing from the snapshot, so the reaped
   session's entry and its time were deleted from the file.

After a restart those cells had no time and sorted last, below cells untouched for days.
`activity-state.ts` already says a reap must not wipe the times a restart needs. The merge undid
that one persist later.

## Change

`mergeOwnedActivity(onDisk, owned, { isOwned, isTracked })` tells the two kinds of absence apart:

- an owned id that is still tracked (`activity.has`) but absent from the snapshot (hidden, or idle
  with no time) is removed, as before;
- an owned id no longer tracked was forgotten by a reap, which only forgets an idle session, so
  its disk entry stays, forced idle, provided it carries a valid time. Without a time it has
  nothing a restart needs and is removed, as before.

`boundIdleActivity` already caps idle entries at the newest 200, so kept entries do not grow
without bound.

## Scope

- The only other `activity.delete` is `translation-worker.ts`. That session is hidden, so it is
  never in the snapshot and never on disk.
- Not taken: releasing ownership at the reap. A persist already queued for the idle transition
  would then see a foreign id and skip it, leaving a stale `working` entry on disk. Forcing idle
  in the merge covers that case too.

## Tests

- `activity-state.spec.ts`: the reaped-idle case, a reaped entry still marked working or waiting,
  a tracked but hidden id, a reaped entry without a time or with a malformed one, and a foreign
  untracked id. Removing the new branch, or keeping the disk entry without forcing it idle, fails
  them.
- `activity-persist-reap.spec.ts`: the real persist chain and file under a scratch home. Reap one
  idle session, persist another, and the reaped one's time is still in the file. It fails
  against main's code.
