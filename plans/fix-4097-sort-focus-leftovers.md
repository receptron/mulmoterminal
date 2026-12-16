# fix: two leftovers of the sort-reorder focus rule (#4097)

#4072 stopped a sort from moving the keyboard, but only for what happens inside the patch that sort
causes. Two cases reach past that patch, and both behaved the same on main before #4072.

## 1. A remote entrant whose host list has not answered

`RemoteHostGate` renders nothing while `configuredRemoteHosts()` is still loading, so a remote cell a
sort brings onto the screen mounts its terminal only when the list answers — after
`suppressAttachFocusUntilSettled` has cleared, so the attach takes the keyboard.

Fix: when the grid holds entrants, any whose host status is `pending` is ALSO held until its terminal
first attaches (`holdUntilFirstAttach`). That attach consumes the hold either way, so a later remount
(Run again) focuses as before.

Whether the user wants that terminal is read AT the attach, from what is true then, not from events
before it. Releasing on events was tried first and the review found a new way past it each round (a
click after a jump, enlarging another cell, a cell added in the background, editing the cell's own
note). So the terminal may take the keyboard only when:

- its cell is the enlarged one at that moment (an enlarged cell takes the keyboard whoever enlarged it,
  the agent's canvas included, which is what an already-mounted cell does on main); or
- a focus request for it, made before it existed (a jump, the palette, focus-next, a session jump, a
  return to the tab), still stands: the keyboard has not moved since (focusing another terminal or
  opening the palette moves it; re-focusing the one that has it, as the zoom retry does, does not), and
  the user has not pressed a key or the pointer in a later task. Presses are watched on window capture,
  where grid shortcuts claim and stop their keys (`attachFocusRequest.ts`).

Everything else leaves the keyboard where it is. This deliberately gives up one harmless case: the
keyboard is nowhere and the user turns the page to the cell — it does not focus.

A gone host drops the hold; the host list is watched only once such a hold exists, so a machine with
no remote cell never asks for it.

## 2. A memo editor on a tile the sort moves

Moving a tile in the DOM blurs the focused memo input, and `onMemoBlur` saved and closed the editor
at once. The sort rule gives focus back after the patch, but by then the input was gone.

Fix: `afterBlurUnlessRefocused` acts on a blur after the patch settles, and not at all when focus came
back to the same element while the window has focus. A blur the user meant (click away, Tab, switching
windows, which leaves the input active) still saves and closes, one tick later. The callback is queued
with `nextTick` during the flush, so it runs after the give-back the sort watcher queued earlier.

## Verified

- `useSortReorderFocus.spec`: a remote entrant whose terminal arrives after the list answers does not
  take the keyboard; the hold is used up by that attach; a page turn, a selection or focus-in, enlarging
  another cell, or a status update leaves it held; enlarging the cell lifts it, unless another cell is
  enlarged by the time it arrives; a gone host drops it; a local form started later focuses; a blur
  caused by the sort's move does not close the editor.
- `attachFocusRequest.spec`: a focus asked for before the attach wins over both holds once and uses all
  of them up; it is dropped by a later press (a shortcut-claimed key included) or by the keyboard
  moving; it is kept through the press that made it, past that task when nothing contests it, and
  through a re-focus of the terminal that already has the keyboard.
- Each rule broken on purpose turns one of those specs red.
