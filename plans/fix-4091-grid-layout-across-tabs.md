# fix: two open tabs overwrite each other's grid layout (#4091)

## Problem

Each tab keeps its own copy of the grid state and writes the whole copy to `localStorage` (`grid_v2`)
and the server on every change (`saveGridState`, `src/composables/gridLayoutMirror.ts`). A tab never
learns of a layout another tab saved since. The next change it makes, automatic (a pub/sub `created`
adopting an unplaced session) or the user's own, writes its stale copy over the newer one, and a
cell added only in the other tab is gone on reload.

## Decision (asked and answered twice)

First choice: each tab takes in, live, the layout another tab writes (`storage` event). Built,
reviewed, and dropped: a session is held by one tab at a time, so showing the other tab's new cell
here attaches to its session and detaches it from the tab that opened it ("[detached — this session
is open in another window]", seen in a real browser). Mounting another tab's cells also let a remote
reflow unmount a running command cell (which kills it) and stole focus.

Second choice, built here: **merge at save time**. A save writes this tab's grid plus what another
tab changed since this one met storage. Nothing the other tab owns is shown or attached here; it
appears on a reload, as before.

## Design

`src/components/gridLayoutToWrite.ts`, pure: `planWrite(mine, stored, memory)`, where `stored` is
what storage holds now as `parseGridState` reads it, and `memory` is what this tab remembers between
saves. It returns the layout to write and the memory to keep once the write landed or was refused.

Everything is decided by **session**, not by cell id: a cell keeps its id when it is started again
on a new session, and a closed conversation reopens under a new id with its old session.

The memory holds four sets of sessions:

- `lastStored`: what storage held when this tab last read it or wrote to it. After a successful
  write it is the write *read back*, so a cell the reader's cap left out is not later taken for one
  another tab closed.
- `mineBefore`: what this tab's grid held at its last save.
- `closedHere`: sessions this tab closed whose removal has not reached storage (a refused write).
  Cleared by a successful write, so a session closed here and later reopened by another tab is
  carried again.
- `closedElsewhere`: sessions this tab still shows that another tab closed, until storage holds them
  again or this tab's grid drops them.

From those:

- **A cell another tab closed is left out**: a session missing from storage that this tab showed at
  its last save (`mineBefore`) while storage held it (`lastStored`), or one already in
  `closedElsewhere`. This also covers another tab starting a shared cell again: the old session
  leaves storage, the new one is carried.
- **This tab's own new cell is kept**: its session was not shown here at the last save. That includes
  a session this tab only carried and then opened itself after another tab closed it.
- **A cell another tab opened is carried into the write**: a stored session this tab neither shows
  nor is in `closedHere`, one cell per session, after the stored cell it followed or at the end, under
  an id no cell here has. The stored cell it followed is found by session, since two tabs restarting
  one cell leave two cells with that cell's id.
- **This tab's order, fields and view win** for every cell both have; `expanded` is dropped if its
  cell went, `page` is clamped. Returns `mine` itself when nothing differs.

`gridLayoutMirror.ts` keeps the memory (reset by `loadGridState`) and writes the planned layout.
What it sends to the server is read from storage at the moment of sending when the browser took
this tab's last save, since another tab may have stored a newer layout during the debounce, the
offer's hold, or before a page-leave beacon; when the browser refused it, this tab's grid is
planned again over what storage holds at sending (its own layout only when storage cannot be read).
Restore asks the server copy again and opens only offered cells it still offers: one another tab
opened, or closed and copied to the server, since the offer appeared is left alone.

`GridView.vue` is not changed.

## Left out

- Two tabs writing within the same moment: the later write wins, as before.
- A tab does not see the other tab's cell until it reloads. Seeing it live needs a cell that shows a
  session without attaching to it, which this grid has no form of.
- Above `MAX_TERMINALS` running cells in the two tabs together, the reader keeps the first ones and a
  cell past them can be lost from storage.
- A tab whose write was refused keeps its close in `closedHere` until a write lands, so another tab
  reopening that session meanwhile is not carried.
- A session another tab closed within the server copy's debounce before Restore is
  pressed is still in that copy, and Restore opens it again.
- Not changed here: an empty legacy layout migrated on load is saved before the offer's hold begins.
