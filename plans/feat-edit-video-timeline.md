# feat: editVideo — the timeline: trim, split, reorder, delete (part 2 of #3716)

## Goal

Part 1 (`plans/feat-edit-video.md`) shows the agent's plan and plays it. Part 2 lets the user change the
clips on the card — trim a clip's start or end, split the clip under the play head, move a clip earlier or
later, delete one — keeps those edits in `viewState`, and hands the whole edit back to the agent to render.
Editing the timed text is part 3; here the text is kept exactly as it is through every clip edit.

## Shape

Copied from `animateVector` (`animationData.ts`, `keyframeEditing.ts`, `Timeline.vue`, `View.vue`), the
card that most recently grew the same thing:

| File | Role |
|---|---|
| `clipEditing.ts` (pure) | `trimClip`, `canSplitAt` / `splitAt`, `moveClip`, `deleteClip`. Each returns a new edit, read again through `readVideoEdit`, so the card never holds what a call could not have produced. An index or time that names nothing returns the edit unchanged |
| `editData.ts` | `agentEdit` (the agent's edit without the note), `shownEdit` (viewState's edit when it passes `isVideoEdit`, else the agent's), `handBackText` (path JSON-quoted, the whole edit as JSON) |
| `Timeline.vue` | one bar per clip in play order, as wide as its length on the edited timeline, a handle at each end, the play head over them |
| `View.vue` | holds the edit shown; persists it to `viewState`; Split / Delete / Move earlier / Move later for the selected clip; Send and Reset |
| i18n (5 locales) | the new words, typed against `en` |

## Decisions

- **Times are kept to a hundredth of a second** (as `animateVector` snaps keyframes), so a drag does not
  leave 12.3456789 in the plan the agent renders.
- **A clip is never shorter than `MIN_CLIP_LENGTH_S` (0.1 s of source)** through a trim or a split, and a
  trim never crosses the clip's other end. A clip the agent made shorter than that is not lengthened by a
  trim of its other end, only kept from shrinking further.
- **Split** is at the play head, in the clip `locate` names there; it is refused (button disabled) at a
  boundary, within `MIN_CLIP_LENGTH_S` of one, or when the edit already has `MAX_CLIPS`. Both halves keep the
  clip's speed, so the edit's length does not change.
- **Delete never removes the last clip**: an edit with no clip is not one (`readVideoEdit` refuses it).
- **Reorder** by buttons on the selected clip and by the arrow keys on a focused bar, focus following the bar
  to its new place. Dragging bars to reorder is not in this part.
- **Trim by drag**: one pointer owns the gesture; the scale (pixels per output second) is taken when the
  drag starts, since the bars change width as it goes; `pointercancel` puts the edit back as it was before
  the drag; an unmount mid-drag commits it (the house rule from `animateVector`). Arrow keys on a focused
  handle trim a tenth of a second, a second with Shift.
- **While trimming, the player shows the frame at the edge being moved**, so the user sees where the cut is.
  Any edit pauses the player; after a split, delete or move the play head is held inside the new length.
- **Timed text is untouched** by every clip edit: its times are on the edited timeline, and moving it with
  the clips is a decision for part 3, where the text is editable.
- **The hand-back** says the path (JSON-quoted, as `retouchPhoto` quotes its path) and carries the whole edit
  as JSON; the skill and the tool prompt regain the sentence part 1 removed: render exactly what the user
  sends back.
