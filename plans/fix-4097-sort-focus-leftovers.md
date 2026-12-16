# fix: two leftovers of the sort-reorder focus rule (#4097)

#4072 stopped a sort from moving the keyboard, but only for what happens inside the patch that sort
causes. Two cases reach past that patch, and both behaved the same on main before #4072.

## 1. A remote entrant whose host list has not answered

`RemoteHostGate` renders nothing while `configuredRemoteHosts()` is still loading, so a remote cell a
sort brings onto the screen mounts its terminal only when the list answers — after
`suppressAttachFocusUntilSettled` has cleared, so the attach takes the keyboard.

Fix: when the grid holds entrants, any whose host status is `pending` is ALSO held until its terminal
first attaches (`holdUntilFirstAttach`). That attach consumes the hold either way, so a later remount
(Run again) focuses as before. The late terminal takes the keyboard only if nothing else has it (the
active element is the body or none). A gone host drops the hold; the host list is watched only once
such a hold exists, so a machine with no remote cell never asks for it.
A later sort that moves the tile being typed in also holds, for its patch, every waiting terminal
already on screen: the move drops focus to the body before the list's answer can mount it.

Decided with the maintainer after four review rounds: an earlier version also let the terminal take
the keyboard when the user had asked for it (its cell enlarged at the attach, or a jump made before it
existed). Each round found a new way for those signals to be stale or to be lost — a later click, a
shortcut claimed at window capture, the zoom retry, a second sort, an editor opened after enlarging —
so both exceptions were dropped. The accepted cost: a jump to, or an enlargement of, a cell whose
terminal is still loading leaves the keyboard where it visibly is; on main the terminal takes it.

## 2. A memo editor on a tile the sort moves

Moving a tile in the DOM blurs the focused memo input, and `onMemoBlur` saved and closed the editor
at once. The sort rule gives focus back after the patch, but by then the input was gone.

Fix: `afterBlurUnlessRefocused` acts on a blur after the patch settles, and not at all when focus came
back to the same element while the window has focus. A blur the user meant (click away, Tab, switching
windows, which leaves the input active) still saves and closes, one tick later. The callback is queued
with `nextTick` during the flush, so it runs after the give-back the sort watcher queued earlier.

## Verified

- `useSortReorderFocus.spec`: a remote entrant whose terminal arrives after the list answers does not
  take the keyboard from another element — a terminal, an editor in its own tile, or while its cell is
  enlarged; it takes it when nothing has it; the hold is used up by that attach; a gone host drops it
  and a present one keeps it; a local form started later focuses; a blur caused by the sort's move does
  not close the editor.
- `cellMemoIme.spec`: a refocused blur keeps the editor open; a blur that stays away, or an unmount
  right after it, saves once; Enter then blur saves once, Escape then blur saves nothing.
- Each rule broken on purpose turns one of those specs red.
