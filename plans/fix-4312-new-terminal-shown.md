# A terminal opened beside another is on the page the grid turns to (#4312)

## Problem

`insertCellAfter` names the page by the cell's place in the manual order. On sorted tiles that is another page's number.
"New terminal beside this one" and a script run from a cell used its answer as it was, so the grid could turn to a page
without the new cell, which then did not start.

Separately, `placeCell`, the shared way to place a cell, gave the keyboard only to a cell that already has a session. For
a shell, a launcher or a script it left it to the last terminal to mount, which on a page just turned to is any of them.

## Change

- Both ways go through `placeCell`, which turns to the page that shows the cell in the order on screen.
- `placeCell` goes to every cell it places, with or without a session.
- A shell, a launcher or a script counts as working before it is placed. Its cell reports that while it is set up, before
  its terminal exists. Sorted as idle until then, it could leave the page turned to before it had started.
- A directory's priority that is already read counts as soon as the terminal is placed (`useDirPriorities` with a "sync"
  watch), so the page is chosen from the order the tiles are drawn in. The other inputs of the order either are in the
  stored cells or come from a request, which is answered after the terminal is there.
- `runScriptInNewCell` becomes `spareScriptCell`: it only describes the cell; placing it is the grid's.

An agent's cell has no terminal yet at that moment. It takes the keyboard as it attaches, as before.

## Left out

- `insertCellAfter` keeps naming the manual page: ordering needs the live status, which it is not given.
- A launch chosen while another screen is in front of the grid starts behind it, as before.
- The script handed over as the grid opens (`usePendingScript`) goes the same way, but nothing in the app requests one
  any more. Removing it is a change of its own.
