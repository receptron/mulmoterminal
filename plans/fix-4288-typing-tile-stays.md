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
- Wanted are the cell the grid last went to (palette, next attention, links, a chat shown, a terminal opened) and
  those added since the tile in use took the keyboard. If they fill the page, the one gone to is the last to be left
  out. So nothing that asks for a cell has to let go of the kept one first: the first version did, and the tile that
  came back in that patch could take the keyboard from the one opened.
- The order is not touched. Paging, jumps, the roster and the close notice count positions in it.
- `useShownCells` holds which tile is in use: the last one focus entered, not the one that has it at this
  moment. A screen over the grid, the palette or a toolbar button takes the keyboard for a while, and moving
  a tile in the document drops it too.
- It is kept on the page and in the order it was used in, so it ends when the page is turned or another order picked,
  and at the next change of the order once another tile took the keyboard. Not at once: pressing a button focuses it
  before the click, and a tile that moved in between would not get that click. If the keyboard is still in a tile on screen after such a turn, that tile
  is the one in use. Back from an enlarged cell it is that cell, if it is on the page. Leaving the office brings back
  the tile in use before it, unless the chat had the keyboard there. The chat gets it back in its tile, as before, so
  then it is the one in use.
- A cell added or closed brings others onto the page. Those did not come because someone asked, so they do not take
  the keyboard as they mount (`broughtByOthers`), as #4072 has it for a sort. This holds in manual order too, and
  when the close leaves no last page and the one before comes instead. After a close, one of them may take the keyboard
  only when nothing has it, as when the terminal with the keyboard is the one closed. A field or a button outside the
  tiles, such as the palette's, counts as having it.

- A session the sweep places does not turn a sorted page. The page the insert names is the one in manual order, which
  holds other cells once sorted. The session is where the sort puts it.

## Not changed

A session another window or a schedule starts, to be shown, still takes the keyboard when its cell lands on
the page, as in manual order. The tile typed in before is then no longer the one in use.
