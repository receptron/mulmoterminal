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

`src/components/gridLayoutToWrite.ts`, pure: `layoutToWrite(mine, stored, seen)`, where `stored` is
what storage holds now as `parseGridState` reads it, and `seen` is what this tab has met.

- **A cell another tab opened is carried into the write**: a stored running cell on a session this
  tab never held and does not hold now. One per session. It goes after the stored cell it followed,
  matched by id or session, or at the end. It gets a uid no cell here has; that uid lives only in
  the write.
- **A cell another tab closed is left out**: a cell of this tab that storage once held (`seen`) and
  holds no longer, by id or session.
- **This tab's own new cell is kept**: storage has never held it, so its absence says nothing.
- **This tab's order, fields and view win** for every cell both have; `expanded` is dropped if its
  cell went, `page` is clamped.
- Returns `mine` itself when nothing differs.

`seen` is the pair this needs to tell "closed elsewhere" from "never written":
`storedCells` (each running cell met in storage, as `id` + `session`, since a restarted cell keeps
its id under a new session) and `mineSessions` (each session this tab's grid has held, so a session
closed here is not carried back in). Both only grow, kept in `gridLayoutMirror.ts` and reset by
`loadGridState`.

A cell joins `storedCells` from this tab's own write only once `localStorage.setItem` succeeded: a
write a full disk refused was never stored, and counting it would read its absence next time as
another tab closing it. The server copy is sent the merged layout too.

`GridView.vue` is not changed.

## Left out

- Two tabs writing within the same moment: the later write wins, as before.
- A tab does not see the other tab's cell until it reloads. Seeing it live needs a cell that shows a
  session without attaching to it, which this grid has no form of.
- `MAX_TERMINALS` is not re-applied to the merged layout.
