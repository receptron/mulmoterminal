# feat: editVideo — edit and retime the timed text on the card (part 3 of #3716)

## Goal

The third of #3716's parts: the subtitles and titles over the edit can be written, retimed, moved, placed
and deleted on the card, instead of described to the agent in words. Part 2 (the clip timeline: trim,
split, reorder, delete, the edit kept in `viewState`, Reset, the hand-back) is being built at the same
time and owns `View.vue`, `toolDefinition.ts`, `editData.ts`, `execute.ts` and the skill, so this part
lands in two stages.

## Stage 1 (this branch): the pieces that touch none of part 2's files

| File | Role |
|---|---|
| `plugins/editVideo/textEditing.ts` (pure) | the card's edits to the text: add at an output time, change the words, retime the start or the end, move keeping the length, change the position, delete. Each takes a `VideoEdit` and returns a new one; clips are never touched |
| `plugins/editVideo/TextEditor.vue` | the list of texts as controls: props in (texts, the edit's length, the play head, the selected row), events out. No `viewState`, no grant, no video |
| `plugins/editVideo/i18n/*` | the editor's words in the five UI locales, beside the card's existing ones |

Decisions:

- **Every result is a stored edit** (`isVideoEdit` holds): times inside `[0, edit length]` (and the reader's
  day), an end after its start, words trimmed and within the reader's length, at most the reader's count of
  texts. The limits are `edit.ts`'s, imported, not copied.
- **A change that cannot apply returns the same edit object**: an unknown index, a time that is not a finite
  number, words that are empty once trimmed, a text added to a full list. The card can tell "nothing
  happened" by identity, as `keyframeEditing.ts` does.
- **Times are kept to a hundredth of a second**, as the keyframe editor keeps them; the edit's own end is
  the one unsnapped value a time may be held at.
- **A text lasts at least a tenth of a second** (or the whole edit, when the edit is shorter). Moving one
  edge past the other holds it that far from the other edge rather than pushing the other edge.
- **Adding** starts a text at the play head, as the button says, at the bottom: the default length, cut
  short at the edit's end (only at the very end is the start held back, by the minimum length). Moving a
  text is the opposite: it keeps its length and is pulled earlier. It is appended, so the rows of the texts already there keep their places while the
  user is editing them; the new row's index is returned.
- **Words are cut, then trimmed**: a cut that ends on a space would otherwise be trimmed again by the
  reader and the stored-edit check would fail.
- **The editor applies an input when it is left** (`change`, not `input`), as `KeyframeControls.vue` does:
  a time typed digit by digit passes through values the user did not mean.

## Stage 2: the editor on the card

Merged part 2's branch (`feat/edit-video-timeline`, #3727) and wired the editor in:

- **`View.vue`** shows `TextEditor` in place of part 1's read-only text list. Every text change goes through
  one `changeText`: applied to the edit the card holds, kept in `viewState.edit` at once, and clearing
  "Sent", as clip edits do. Unlike a clip edit it does not stop the player: the clips did not change, so
  where the player is still holds. Reset goes back to the agent's text and clears the selected row; Send
  carries the texts, since the hand-back is the whole edit.
- **Selection**: `selectedText` is set by focus entering a row, by "play from here", and by adding (the new
  row). Deleting a row clears it when it was the selected one and moves it up when it was below
  (`selectionAfterRemove`, pure).
- **Play on a text past the end** does not start the edit over (the play head at the end means "from the
  start" for the Play button): it stops the player at the edit's end and selects the row.
- **"Move to the play head"** per row: `moveText` at the play head, keeping the length. With start and end
  typed and the add button, that covers every function in `textEditing.ts`.
- **Text past the edit's end after a clip is trimmed or deleted: left as it is.** A clip edit never touches
  the text (`clipEditing.ts` already said so), and a text whose start is at or after the edit's end is still
  a stored edit, so the guard holds with no rule at all. The editor marks such a row as not seen; the tool
  result already names it to the agent ("Not seen: …"), and both now use the same predicate,
  `startsAfterEnd` in `timeline.ts`. Dropping or clamping it instead would lose the user's text on a trim
  they then undo by dragging back, and would make a clip edit decide something about text. A text that
  starts before the end and runs past it needs nothing: it is cut at the end, on the card and by ffmpeg.
- **One copy of each rule**: `snapTime` comes from `clipEditing.ts`; the cut-then-trim of words is
  `cutWords` in `edit.ts`, used by the reader and the editor.
- **The skill and the tool** say the user can change the text on the card too and that the hand-back
  carries it; the skill says a text past the end is rendered as it is and mentioned, not moved.
  `docs/guide/{en,ja}/features.md` describe the editor.
