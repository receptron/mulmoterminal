# fix: a pushed row without changedAt stays unknown (#3902)

Follow-up to #3846, reported against 15.19.0.

## Problem

Ordering by `statusChangedAt` (newest) put cells whose time is not known at the top after a
restart, although the guide says such a cell counts as the oldest. The persisted times and
`/api/activity` were right; the grid's own record was not.

`foldCellActivity(prev, next, fallback_ms)` took `next.changedAt ?? fallback_ms` whenever the
attention state moved (or the grid held nothing yet). The seed passed `null`, the live push paths
(`useGridActivity`, `useRemoteGridActivity`) passed `Date.now()`. A pushed row with
`changedAt: null` was therefore stamped with its arrival time, and a later seed for the same state
kept that time (`prev.since ?? …`).

## Why the fallback can go

The server stamps `at` on every transition it makes (`nextActivity`, `nextDialogActivity`), so a
row without a stamp is never "just changed": it is a state restored with no time. Arrival time is
a wrong answer for it, and "unknown" is the one the comparator already handles.

## Change

- `foldCellActivity(prev, next)`: no fallback parameter; a moving state takes `next.changedAt`, null included.
- Both composables drop the argument.
- Specs: the fallback test becomes "stays unknown"; `useGridActivity.spec.ts` adds the push-during-seed case.

## Trade-off

A remote host older than #3668 sends no `changedAt` at all. Its cells used to get arrival times on
pushes; now they stay unknown and sort as the oldest, like the seed already made them.
