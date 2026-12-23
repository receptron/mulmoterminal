# fix: a remote terminal that arrives late takes the keyboard from the one gone to (#4239)

A remote cell shows no terminal until the list of configured hosts answers (`RemoteHostGate`). When it does, the
terminal attaches and focuses itself, although the user has gone to another terminal since.

## Rule

Every waiting terminal on screen mounts in the one patch the answer causes, so who may take the keyboard is decided there
(`lateRemoteFocus.ts`), from where the keyboard is at that moment:

- with a cell enlarged, only that one can take it, since the others are off screen;
- the cell the user last went to takes it, if nothing has it or it is still where that move left it;
- otherwise, when nothing has it, or it is on the button of a page turned to that shows nothing else to type in, any of
  them does, as before;
- otherwise none does.

"Went to" is a jump (`focusSoon` in `useGridJumps`), an enlarged or collapsed cell, a remote cell just added, or a page
turned, which names no cell; a cell enlarged at load counts too. A later one replaces it. A key with nowhere to go is not one.
A page or an enlarged cell that changes together with the set of cells is not read as a choice either, even when it was the
user's: a cell the server adds or closes looks the same, and taking the keyboard wrongly is the worse mistake.

The change of the screen and the answer are read by one watcher, choice first: Vue does not order two watchers of one
component by where they are registered.

## Why not marks made earlier

The first version held the cells each change brought on screen, with exceptions for the one gone to. Review found the marks
and the exceptions going stale: a second jump on the same page, a field used since, a page visited again, a link that opens
the grid, several cells restored at once. Deciding at the answer needs none of them.

The holds of a sort (#4097) and of a change under a screen in front (#4235) are unchanged.

## Tests

`GridViewLateRemote.spec.ts` mounts the grid with real focus and answers the host list late, for each way to a terminal and
for each remote terminal that is to have the keyboard.
