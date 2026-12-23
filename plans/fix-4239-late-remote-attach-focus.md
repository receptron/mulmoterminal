# fix: a remote terminal that arrives late takes the keyboard from the one gone to (#4239)

A remote cell shows no terminal until the list of configured hosts answers (`RemoteHostGate`). When it does, the
terminal attaches and focuses itself, although the user has gone to another terminal on that page since. #4097 holds such
a cell when a sort brought it on screen; a change the user made was left out.

## Fix

`useSortReorderFocus` already sees every change of the screen. When the change is not a sort's, it now holds the waiting
remote cells the change brought on screen, through the same `useWaitingHolds`. A held terminal takes the keyboard only when
nothing else has it. Doing it there covers the palette, a link, a session jump, moving the focus across a page, a page tab,
and enlarging a cell (which brings every cell on screen), with no change in the callers.

Not held:

- the cell the user goes to: `useGridJumps` says which, for the patch it causes, and the enlarged cell is one too;
- a cell just added: the user opened it;
- the cells of a page that shows nothing else: there is no terminal to keep the keyboard in, and the page button that was
  pressed would otherwise keep it.

`attach` read its two holds with `&&`, so the second one was left over when both were set, and would refuse a later attach
the user asked for. Both are now read.

## Left out

A remote cell already on screen when the user goes to another: the page shown at load, before the list has answered.
Nothing comes on screen then, so there is no change to act on.

## Tests

`GridViewLateRemote.spec.ts` mounts the grid with real focus and answers the host list only after the wanted terminal has
the keyboard, for each way there, and the reverse for each cell that is not held.
