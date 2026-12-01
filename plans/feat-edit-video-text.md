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
- **Adding** places a text of a default length at the play head, pulled earlier when it would run past the
  end, at the bottom. It is appended, so the rows of the texts already there keep their places while the
  user is editing them; the new row's index is returned.
- **Words are cut, then trimmed**: a cut that ends on a space would otherwise be trimmed again by the
  reader and the stored-edit check would fail.
- **The editor applies an input when it is left** (`change`, not `input`), as `KeyframeControls.vue` does:
  a time typed digit by digit passes through values the user did not mean.

## Stage 2 (after part 2 merges)

- Wire `TextEditor.vue` into `View.vue`'s state: the edited `VideoEdit` part 2 keeps in `viewState`, each
  event applied through `textEditing.ts` and written back as part 2's clip edits are, the selected row,
  and "jump" playing from the text's start.
- Replace part 1's read-only text list with the editor.
- Texts that end past the edit after a clip is trimmed: decide whether the card fits them to the new length
  or leaves them for the agent (the reader already keeps them; ffmpeg draws nothing past the end).
- Update `mulmoterminal-video-edit`'s SKILL.md: the user may have changed the text on the card, and the
  hand-back carries it.
