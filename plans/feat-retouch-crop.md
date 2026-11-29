# feat: crop in retouchPhoto (part of #3639)

## Goal

The agent can crop (to a ratio, or to the part that matters), and the user can drag a crop box on the
card with a choice of ratio. Perspective stays open in #3639.

## Shape

| File | Change |
|---|---|
| `crop.ts` (new, pure) | `CropRect` in fractions of the frame; `normalizeCrop`, `isCropShape`, `cropPixels`, `turnCrop`, the two mirrors, `aspectRatio`, `fitAspect`, `dragCrop` |
| `geometry.ts` | `crop` joins `Geometry`, applied last; normalized, guarded, and part of `isUntransformed` |
| `canvasRender.ts` | the canvas takes the crop's pixel size and is offset by its corner before the rest of the transform |
| `CropOverlay.vue` (new) | the box: drag the middle to move, a corner to resize; arrow keys move, Shift+arrow resizes |
| `View.vue`, `i18n/` | a Crop toggle, a ratio menu (free, original, square, 4:5, 3:2, 16:9, 9:16) and Reset crop; the whole frame is shown while the crop is edited |
| `execute.ts`, `toolDefinition.ts` | `geometry.crop` in the schema and the message; the prompt shows how to turn a ratio into fractions |

## Decisions

- **Fractions of the frame after rotate, straighten and flip.** That is what both the agent (looking at
  the photo as it will be) and the box on screen work in, and it is independent of the preview's size.
- **Turning or flipping keeps the same part of the photo**: the buttons move the crop with the frame
  (`turnCrop`, the mirrors), and a locked ratio becomes its quarter-turned twin (16:9 and 9:16) or
  free when the menu has no twin. The canvas spec checks this for every quarter turn and flip.
- **A minimum side (`MIN_CROP_FRACTION`) wins over a locked ratio** on a frame too elongated to hold
  that ratio at the minimum, so a card never saves a crop its own guard would refuse. Found by the
  generated drags in `crop.spec.ts`.
- **The ratio choice is the card's state, not the photo's**: a reopened card starts free, with the
  crop it saved.
