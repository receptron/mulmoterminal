# fix: two leftovers of the sort-reorder focus rule (#4097)

#4072 stopped a sort from moving the keyboard, but only for what happens inside the patch that sort
causes. Two cases reach past that patch, and both behaved the same on main before #4072.

## 1. A remote entrant whose host list has not answered

`RemoteHostGate` renders nothing while `configuredRemoteHosts()` is still loading, so a remote cell a
sort brings onto the screen mounts its terminal only when the list answers — after
`suppressAttachFocusUntilSettled` has cleared, so the attach takes the keyboard.

Fix: when the grid holds entrants, any whose host status is `pending` is ALSO held until its terminal
first attaches (`holdUntilFirstAttach`). That attach consumes the hold, so a later remount (Run again)
focuses as before. The grid drops a waiting hold sooner when:

- the cell leaves the screen (a later page turn or sort is its own decision), or
- the user selects the cell (taking it over means its terminal may have the keyboard).

Only a remote cell waits: a local cell with no terminal yet (a launch form) is started by the user,
and that start must focus.

## 2. A memo editor on a tile the sort moves

Moving a tile in the DOM blurs the focused memo input, and `onMemoBlur` saved and closed the editor
at once. The sort rule gives focus back after the patch, but by then the input was gone.

Fix: `afterBlurUnlessRefocused` acts on a blur after the patch settles, and not at all when focus came
back to the same element. A blur the user meant (click away, Tab) still saves and closes, one tick
later.

## Verified

- `useSortReorderFocus.spec`: a remote entrant whose terminal arrives after the list answers does not
  take the keyboard; the hold is used up by that attach; leaving the screen or being selected releases
  it; a local form started later focuses.
- `afterBlurUnlessRefocused.spec` and `cellMemoIme.spec`: a blur followed by refocus keeps the box
  open and unsaved; a blur that stays away saves and closes.
- Each rule broken on purpose turns one of those specs red.
