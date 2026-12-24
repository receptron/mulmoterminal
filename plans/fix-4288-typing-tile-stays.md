# fix: a sort takes the tile in use off the page (#4288)

## Problem

A tiled page is a slice of the sorted order. On a full page, a session that arrives, a status change or a
directory rank that comes late can sort another cell ahead, and the last tile goes to the next page. If it was
the one being typed in, its terminal unmounts and the keyboard goes nowhere (#4072 decided that it must not go
to the tile that came in its place, and that still holds).

## Decision

Only the tile in use is kept. Holding the whole order while someone types was the other choice: it would also
hold back the cells that call for attention, which is what the sort is for.

- `cellsToDisplay` takes the tile to keep. Sorted after the page it takes the last place, before it the first;
  the tile that had that place is left out. No other tile moves.
- The order is not touched. Paging, jumps, the roster and the close notice count positions in it.
- `useShownCells` holds which tile is in use: the last one focus entered, not the one that has it at this
  moment. A screen over the grid, the palette or a toolbar button takes the keyboard for a while, and moving
  a tile in the document drops it too.
- It is let go when
  - another tile is used;
  - the page is turned or another order picked;
  - a cell is enlarged. Back in tiles the page is the one holding that cell, which is then the one in use;
  - the grid goes to another cell (palette, next attention, links), as that can be the one left out;
  - a cell the user opened comes onto the page, for the same reason. One added behind or aside does not count.

## Not changed

A session another window or a schedule starts, to be shown, still takes the keyboard when its cell lands on
the page, as in manual order. The tile typed in before is then no longer the one in use.
