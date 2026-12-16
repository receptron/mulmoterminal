# fix: an empty legacy grid layout is not sent over the server copy (#4110)

## Problem

`loadGridState` saves a migrated legacy layout (`grid_state_v1`) before it decides to hold writes
for the restore offer (#3427). `saveGridState` schedules the debounce timer while `held` is still
false, and `send()` did not check `held`, so a legacy layout that migrates to an empty grid was
POSTed over the server copy the offer was about to restore. Reproduced in
`gridLayoutMirror.spec.ts` (both an empty `sessions` list and one with no valid ids).

## Rule

Nothing reaches the server while the offer holds writes, whichever timer or path asked. `flushOnLeave`
already said so; `send()` now does too. The change stays pending (`unsent`), and `release()` (Restore
or Dismiss) schedules it.

## Change

- `src/composables/gridLayoutMirror.ts`: `send()` returns early while `held`.
- `test/src/composables/gridLayoutMirror.spec.ts`: a migrated empty legacy layout sends nothing
  while the offer is open, and sends once it is dismissed.

## Not changed

The order inside `loadGridState` (migration save before the hold). With `send()` refusing while
held, the order no longer matters, and the guard also covers any other timer started before a hold.
