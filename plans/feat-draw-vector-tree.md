# feat: object tree, align / distribute and fill / stroke controls in drawVector (part 3 of #3676)

## Goal

The last of #3676's three parts: an object list that reaches into groups (show / hide, lock, rename,
reorder, select), a selection of several objects to align and distribute, and controls for the
selected object's fill, outline and opacity.

## Shape

| File | Role |
|---|---|
| `tree.ts` (new, pure) | objects addressed by their path in the tree (`[2, 0]` is the first child of the third object): read, change, rename (only the renamed one numbered on a clash), move up or down among its siblings, the rows of the list |
| `align.ts` (new, pure) | an object's box on the drawing; align a selection to its left / centre / right / top / middle / bottom; distribute three or more so their centres are evenly spaced |
| `ObjectTree.vue` (new) | the list, top first, indented by depth: select (Shift adds), show / hide, lock, rename, up / down |
| `PaintControls.vue` (new) | the selected object's fill (or none), outline colour (or none), width, dashes, caps, joins, and opacity; opacity only for a group |
| `AlignBar.vue` (new) | the six alignments and the two distributions, offered for two or more (three for distribute) top-level objects |
| `TransformHandles.vue` | Shift-press adds or removes an object; every selected object outlined, handles only when one is selected |
| `View.vue` | a selection of tree paths; the single top-level selection the handles, points and pen work on |

## Decisions

- **A selection is a list of tree paths.** The handles, point editing and the pen act when exactly one
  top-level object is selected, as before; the tree and the paint controls also reach objects inside groups.
- **Align and distribute work on top-level objects**, by their boxes on the drawing, moving each by
  changing its x / y: a group moves as one. Objects selected inside groups are left out of them.
- **Align to the selection's own box** (its leftmost edge, its centre…), as drawing tools do with no key object.
- **Distribute spaces centres evenly** between the two outermost, keeping those two where they are.
- **Renaming numbers only the renamed object** on a clash, never another one (as in composeLayers).
- **Every edit is read again through `readDrawing`.**
