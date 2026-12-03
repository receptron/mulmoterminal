# feat: undo and redo in the editors, starting with drawVector

None of the editors (retouchPhoto, drawVector, composeLayers, animateVector, editVideo) could undo a
change. This adds the parts every editor shares to `plugins/editorKit/`, and wires drawVector first.
One PR per editor after it.

## Shared parts (pure)

- `editHistory.ts`: the states an editor KEPT, as past / present / future.
  - `recordEdit` keeps a new state, drops what was undone, and records nothing for the state it
    already has (compared by identity).
  - `undoEdit` / `redoEdit` move one step, and do nothing past either end.
  - At most `EDIT_HISTORY_LIMIT` states back.
- `historyKeys.ts`: `historyStepOf` maps Cmd/Ctrl+Z to undo, and Shift with it or Ctrl+Y to redo.
  A press in a field (`isTypingTarget`: input, textarea, select, contenteditable) is left to the
  field's own undo.

## drawVector

- Every `persist()` (the point where the card saves a change) records the drawing, so a drag is one
  step. Going back to the agent's version is a step too, so it can be undone.
- An undo or a redo restores that drawing and saves it without recording it. It also clears the
  selection, which may name objects the drawing no longer has, and goes back to the select mode.
- Undo and redo are icon tools in the toolbar, disabled when there is nothing to step to.
- The keys are handled on the card, which is focusable (`tabindex="-1"`), so with several cards on
  the Canvas only the one in use answers.
- After a step, focus is put back on the card when it left it, or when it sits on a now-disabled
  button: Chromium drops the focus of a button that becomes disabled, and the next Cmd+Z then
  reached nothing. That was found driving the real app.

## Tests

- `test/plugins/editorKit/editHistory.spec.ts`: the cases, plus a model check against a plain list
  and a cursor over generated sequences of keeps, undos and redos.
- `test/plugins/editorKit/historyKeys.spec.ts`: each key that steps and each that does not, and
  the typing targets.
- `test/plugins/drawVector/undo.spec.ts`:
  - the buttons, the keys, a field keeping its own Cmd+Z;
  - the reset being undoable;
  - the focus kept after the last undo.

## retouchPhoto, and the shared composable

The second editor brought a second copy of the wiring, so it moved into
`plugins/editorKit/useEditHistory.ts`:

- `record(state)` at each save;
- `step("undo" | "redo")`, which hands the state to the card's `restore`;
- `undoable` / `redoable`;
- `onKey` for the card's keydown;
- `focusOnPress` for its capture-phase pointerdown, so a press on a surface that prevents its own
  default still brings the keys to the card (codex round 1 on #3781);
- putting focus back on the card after a step.

drawVector uses it with no change in behaviour: its undo specs pass unchanged.

`recordEdit` takes `same`. retouchPhoto's look is its adjustments, geometry, filter, masks and the
crop aspect the selector shows, and its `same` compares looks by value (serialised), so a slider let
go where it was, or a reset that lands where the look already is, records nothing (codex round 1 on
#3782). The parts are built in one key order by the same code, and a save serialises them once. One undo is one `change`: a slider moved with the arrow keys
fires one per step, so one undo goes back one step.

## composeLayers, animateVector and editVideo

The same wiring through `useEditHistory`, each recording at its `persist()`:

- **composeLayers:** clears the selected layer on a step.
- **animateVector:** clears the selected keyframe. A cancelled keyframe drag puts back the very
  state it began from, so it records nothing.
- **editVideo:** clears the selected clip and text, stops the player, and holds the play head inside
  the edit, which may now be shorter.

Each has an undo spec (the button, the keys, the step clearing the selection where it matters),
and dropping its record on save fails it.
