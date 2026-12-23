# fix: a remote terminal that arrives late takes the keyboard from the one in use (#4239)

A remote cell shows no terminal until the list of configured hosts answers (`RemoteHostGate`). When it does, the
terminal attaches and focuses itself, although the user is in another terminal by then.

## Rule

Every waiting terminal on screen mounts in the one patch the answer causes, so who may take the keyboard is decided just
before it (`lateRemoteFocus.ts`), from what has the keyboard at that moment:

- when the user can be typing in it, no late terminal takes it;
- when nothing has it, the enlarged cell takes it, else the one last gone to, else any of them as before.

Everything that has the keyboard counts as in use but the terminal of a cell behind the enlarged one, when the roster hides
it (the filmstrip shows it).

A page's tab, a cell's enlarge button and a roster row let the keyboard go when they are pressed to go to a waiting cell, and
only the one being pressed (`pressedControl.ts`). One that only has focus keeps it, whatever else turned the page or enlarged
the cell: Enter on it may be next.

The launch panel gives focus back to what opened it when it closes. After a remote launch it does not: the new terminal
may still wait, and would find the keyboard in use.

A jump to a cell that waits also keeps the other terminals of the page it turns to from taking the keyboard as they mount.
Without that the keyboard would be in a neighbour the user did not choose, and stay there.

## What is given up

Going to a waiting remote cell on the same page, with a key, leaves the keyboard in the terminal it is in. It is visibly
there, and a click moves it. The same goes for a cell picked while a full-screen view covers the grid, when focus returns to the
terminal it came from, and for a shortcut used while a toolbar button has focus. `sortEntrantFocus.ts` made the same choice for a sort (#4097).

## Why not what the user asked for

Two versions tried to know which cell the user wanted: marks at each change of the screen, then a record of the last
choice. Review kept finding changes that are not the user's (a removal, an insertion, an agent's drawing, a followed link)
and choices that had gone stale. The last cell gone to is still kept, but only to pick among the late ones when the
keyboard is free, so an old one takes it from nobody.

The holds of a sort (#4097) and of a change under a screen in front (#4235) are unchanged.

## Tests

`GridViewLateRemote.spec.ts` mounts the grid with real focus and answers the host list late. `lateRemoteFocus.spec.ts` has
the decision as a table.
