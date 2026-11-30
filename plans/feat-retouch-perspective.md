# feat: perspective correction in retouchPhoto (part of #3639)

## Goal

Straighten converging lines — a building shot from below, a document shot at an angle — with a
vertical and a horizontal keystone slider, and let the agent set them. This is the last geometry edit
#3639 lists.

## Shape

| File | Change |
|---|---|
| `perspective.ts` (new, pure) | `sourceQuad` (the part of the photo stretched to the frame), `squareToQuad` (a projective map), `turnPerspective`, `turnPixels`, `correctPerspective` (bilinear) |
| `geometry.ts` | `perspectiveVertical`, `perspectiveHorizontal` join the slider specs, `NEUTRAL_GEOMETRY` and `isUntransformed`; `sliderOnScreen` replaces the straighten-only on-screen rule |
| `canvasRender.ts` | with a perspective, the photo is turned and corrected in a pixel pass, then the canvas does the rest with no turn |
| `View.vue`, `i18n/` | the two sliders under Orientation; the rotate buttons turn the perspective with the photo |

## Decisions

- **A pixel pass, because the 2D canvas has no projective transform.** Straight lines stay straight
  (a homography from the unit square to the source quad), and every output pixel samples inside the
  photo, so there is no blank area to crop. The quarter turn is applied to the pixels first, so the
  correction is in the frame the user sees; without a perspective the canvas path is unchanged.
- **Order: rotate, perspective, straighten, flips, crop.** The perspective is before the flips like
  the straighten, so its sliders read in the on-screen direction under the flip across their own axis,
  and the rotate buttons turn it the way the stored rotation turns.
- **Sign**: vertical + widens the top (verticals that lean in), horizontal + widens the left side.
- Generated tests hold that lines stay straight, that nothing samples outside the photo, and that a
  turned perspective corrects the same spot of the photo as before the turn.
