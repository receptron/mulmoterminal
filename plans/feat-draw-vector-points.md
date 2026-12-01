# feat: path point editing and the pen in drawVector (part 2 of #3676)

## Goal

The second of #3676's three parts: edit a path's anchor points and curve handles on the card, and draw
new paths (or extend one) with a pen.

## Shape

| File | Role |
|---|---|
| `pathEditing.ts` (new, pure) | a path's anchors and handles where they are on the drawing; moving an anchor (its handles come with it), moving a handle (the opposite one kept in line unless broken), removing a point, closing and opening; the pen's add-a-point and drag-out-a-curve; a new path |
| `transformEditing.ts` | `replaceObject` / `addObject`: whole-object edits, read again like every edit |
| `PointEditor.vue` (new) | anchors and handles over the drawing for the selected path: drag, arrow keys, Delete |
| `PenLayer.vue` (new) | the pen: a click adds a point, a drag pulls out its curve, a click on the first point closes the path |
| `View.vue` | **Select** / **Edit points** / **Pen** modes, **Delete point**, **Close path** / **Open path**, **Done** |
| i18n, docs | five locales; features en / ja |

## Decisions

- **Points are edited in the path's own coordinates.** The pointer is taken back through the path's
  transform (`unplaced`), so a moved, turned or scaled path is edited where it is shown.
- **A handle keeps its opposite in line** (same direction reversed, its own length kept), as drawing tools
  do for a smooth point; with Alt the handle moves alone. An anchor carries its handles.
- **The pen makes a new path** at the drawing's origin when nothing is selected, or adds to the end of the
  selected open path. A press adds a point; dragging before release pulls out its handles (out under the
  pointer, in mirrored); pressing on the first point of a path with two or more points closes it and ends
  the pen. Enter, Escape or **Done** ends it.
- **A new path is outlined** (the default for an open path), named `path`, numbered if taken.
- **Only top-level paths** are edited, as selection is top-level in part 1; groups open up with the tree in part 3.
