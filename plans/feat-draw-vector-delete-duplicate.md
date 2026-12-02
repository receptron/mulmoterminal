# feat: delete and duplicate objects in drawVector

drawVector could add (the pen), move, restyle and reorder objects, but not delete or copy one. With
undo in place (`plans/feat-editor-undo.md`), both are safe to add.

## The rules (`plugins/drawVector/tree.ts`, pure)

- `removeAtPaths(drawing, paths)`:
  - removes every unlocked object named, at any depth;
  - an object inside a group that goes goes with it;
  - a locked object stays, and so does a path with nothing there.
  - Paths are removed later-first, a group's children before the group. Otherwise the next group
    slides into a removed group's place, and a child's path names a child of that one (a spec pins
    it). The comparator decides from the first step the two paths differ at, over both lengths, so
    it answers the same either way round.
- `duplicateAtPath(drawing, path)`: a copy just above the original in its own stack. Every name in
  it (a group's children too) is numbered apart from the drawing's names. It returns the copy's path.
  A copy that would take the drawing past its object limit is refused, as adding an object is: read
  again, the drawing would drop its last objects, and the copy's path could name nothing (codex
  round 1 on #3784).

## The card

- Duplicate (one object selected) and Delete (any selection) beside Move up / Move down.
- On the card: Delete or Backspace removes, Cmd/Ctrl+D duplicates (`objectKeys.ts`, pure). Neither
  acts inside a field, nor while points are being edited (points have their own Delete).
- Deleting clears the selection, which also removes the Delete button, so the card takes focus back
  and the next Cmd+Z still reaches it. That was found driving the real app.

## Tests

- `treeRemove.spec.ts`:
  - the cases, plus a model check over seeded random trees and selections (an object goes when it,
    or a group above it, was chosen and is not locked);
  - the group-slides-into-place case.
- `objectKeys.spec.ts`: each key that acts and each that does not.
- `objectActions.spec.ts`: the buttons, the keys, a field keeping its keys, the selection of a copy,
  undoing a deletion, and focus after a deletion.
