# feat: rotate 90° and flip in retouchPhoto (part of #3639)

## Goal

The agent turns a sideways photo upright, and the user can turn it a quarter at a time or mirror it
from the card. Crop is the next PR; perspective stays open in #3639.

## Shape

| File | Change |
|---|---|
| `geometry.ts` | `Geometry` gains `rotate` (0/90/180/270, clockwise), `flipHorizontal`, `flipVertical`; `toQuarterTurn`, `orientedSize`, `isUntransformed`; the guard accepts each as absent or valid. |
| `canvasRender.ts` | One transform for all of it: rotate, then straighten (cover scale computed on the turned frame), then flip. The canvas takes the turned size. |
| `execute.ts`, `toolDefinition.ts` | The new fields in the schema and the result message; the prompt says straightening is judged after the rotation. |
| `View.vue`, `i18n/` | Rotate left / right and flip horizontal / vertical buttons (flips are toggles with `aria-pressed`), kept in viewState at once. |

## Decisions

- **Order: rotate, straighten, flip — each on the photo as it then looks.** A flip mirrors what the
  user sees, so "flip horizontal" after a quarter turn still mirrors left and right on screen. The
  canvas spec checks where the source's corner lands for each control and for the combinations whose
  order matters.
- **`rotate` is degrees, not a count of turns**, because that is what the agent says; anything else
  normalizes to the nearest quarter turn in 0..270 (-90 is 270). A stored card must already hold one
  of the four values.
- **Fields absent from a stored card read as neutral**, so a card saved with straightening only still
  draws.
- **The card's controls act in the direction seen on screen.** Stored `rotate` and `straighten`
  apply before the flips — what the agent measures on the original file — but a single flip mirrors
  the picture and reverses how a turn looks. So `onScreen` / `turnedOnScreen` invert the value under a
  single flip (two flips are a half turn and need nothing): "Rotate right" always turns clockwise and
  the slider shows and sets the on-screen angle. The canvas spec checks both over every quarter turn
  and flip combination against the replayed transform.
- **"Show the original" shows the untouched photo**, orientation included.
