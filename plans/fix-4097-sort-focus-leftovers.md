# fix: two leftovers of the sort-reorder focus rule (#4097)

#4072 stopped a sort from moving the keyboard, but only for what happens inside the patch that sort
causes. Two cases reach past that patch, and both behaved the same on main before #4072.

## 1. A remote entrant whose host list has not answered

`RemoteHostGate` renders nothing while `configuredRemoteHosts()` is still loading, so a remote cell a
sort brings onto the screen mounts its terminal only when the list answers — after
`suppressAttachFocusUntilSettled` has cleared, so the attach takes the keyboard.

Fix: when the grid holds entrants, any whose host status is `pending` is ALSO held until its terminal
first attaches (`holdUntilFirstAttach`). That attach consumes the hold, so a later remount (Run again)
focuses as before. The hold gives way sooner when:

- the user changes the screen (page, zoom, view mode, sort mode, claim, the stored cells) — every
  waiting hold is dropped. Only those fields count: the grid's watcher also re-runs on a status update
  that changes nothing on screen, and that must not drop anything;
- the user selects the cell (a focus-in on it);
- the host list answers that the host is gone (the gate shows a notice and never attaches);
- something asks to focus the terminal before it exists (a jump, the palette, focus-next): the
  latest such request wins over every hold at that attach (`useTerminalConnections.focus`).

A cell a sort moves off screen keeps its hold: it can only come back by a user change (released) or
another sort (held again), so releasing it there changes nothing.

Only a remote cell waits: a local cell with no terminal yet (a launch form) is started by the user,
and that start must focus.

## 2. A memo editor on a tile the sort moves

Moving a tile in the DOM blurs the focused memo input, and `onMemoBlur` saved and closed the editor
at once. The sort rule gives focus back after the patch, but by then the input was gone.

Fix: `afterBlurUnlessRefocused` acts on a blur after the patch settles, and not at all when focus came
back to the same element while the window has focus. A blur the user meant (click away, Tab, switching
windows, which leaves the input active) still saves and closes, one tick later. The callback is queued
with `nextTick` during the flush, so it runs after the give-back the sort watcher queued earlier.

## Verified

- `useSortReorderFocus.spec`: a remote entrant whose terminal arrives after the list answers does not
  take the keyboard; the hold is used up by that attach; a page turn, a zoom, a selection or a gone host
  releases it; a status update does not; a local form started later focuses; a blur caused by the
  sort's move does not close the editor.
- `useTerminalConnections.spec`: a focus asked for before the attach wins over both holds once, and a
  later focus elsewhere forgets it.
- `afterBlurUnlessRefocused.spec` and `cellMemoIme.spec`: a blur followed by refocus keeps the box
  open and unsaved; a blur that stays away saves and closes.
- Each rule broken on purpose turns one of those specs red.
