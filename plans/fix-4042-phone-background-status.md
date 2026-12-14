# fix: show "working in background" on the phone (#4042)

## Problem

#3977 added the "working in background" state to the PC (grid cells and roster) only. A session whose
turn has ended while background tasks or agents keep running reads "Idle" on the phone.

## Cause

The host keeps the count (`sessionRow` → `background`), but `publishActivity` hands the phone mirror
only `working` / `waiting` / `event` / `workPhase`. The phone (mulmoserver) has no such state either.

## Change (paired with a mulmoserver PR, like #4027)

- Host: the phone's activity doc carries `background`, written only when it is a positive integer
  (`backgroundOf`), so a doc without background work, and an older phone reading it, look as before.
  The count is part of `stateKey`, so a change in the count alone is written.
- Phone: `deriveSessionStatus` reads "background" when neither waiting nor working and the count is
  positive. The same precedence as the PC's `activityStatus` / `workingInBackground`.

## Kept as is

- The PC's own status rules and wording.
- The phone sees no background state from a host without this change: the key is simply absent.
