# fix: a sort takes the tile in use off the page (#4288)

## Problem

A tiled page is a slice of the sorted order. On a full page, a session that arrives, a status change or a
directory rank that comes late can sort another cell ahead, and the last tile goes to the next page. If it was
the one being typed in, its terminal unmounts and the keyboard goes nowhere (#4072 decided that it must not go
to the tile that came in its place, and that still holds).

## Decision

Only the tile in use is kept. Holding the whole order while someone types was the other choice: it would also
hold back the cells that call for attention, which is what the sort is for.

- `cellsToDisplay` takes the tile to keep. Sorted after the page it goes to the end, before it to the start, and
  the nearest tile there that is not wanted is left out. The rest keep the order the sort gives them.
- Wanted are the cells the grid goes to (palette, next attention, links, a chat shown) and those added since the
  tile in use took the keyboard. So nothing that asks for a cell has to let go of the kept one first: the first
  version did, and the tile that came back in that patch could take the keyboard from the one opened.
- The order is not touched. Paging, jumps, the roster and the close notice count positions in it.
- `useShownCells` holds which tile is in use: the last one focus entered, not the one that has it at this
  moment. A screen over the grid, the palette or a toolbar button takes the keyboard for a while, and moving
  a tile in the document drops it too.
- It ends when another tile takes the keyboard, when the page is turned or another order picked, and when a cell
  is enlarged. If the keyboard is still in a tile on screen after that, that tile is the one in use. Back in
  tiles it is the cell that was enlarged, if it is on the page: leaving the office is not going back to its chat.
- A cell added ahead of the page pushes others onto it. Those did not come because someone asked, so they do not
  take the keyboard as they mount (`broughtByAdditions`), as #4072 has it for a sort.

## Not changed

A session another window or a schedule starts, to be shown, still takes the keyboard when its cell lands on
the page, as in manual order. The tile typed in before is then no longer the one in use.
