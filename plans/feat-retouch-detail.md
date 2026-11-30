# feat: sharpness, definition and noise reduction in retouchPhoto (part of #3640)

## Goal

The detail tools phone editors have — sharpness, definition (local contrast at a larger scale) and
noise reduction — under a Detail heading. They need a neighbourhood, so they bring a blur. The
tilt-shift blur from #3640 builds on it next.

## Shape

| File | Change |
|---|---|
| `adjustments.ts` | a `detail` group: sharpness, definition, noiseReduction (0..100) |
| `detail.ts` (new, pure) | a three-pass box blur (≈ Gaussian) on one 8-bit channel, rows then columns with running sums; noise reduction per channel, edge-aware; sharpness and definition on luma |
| `canvasRender.ts` | detail on the finished frame, after the geometry and before vignette and grain |
| `i18n/` | the Detail heading and three labels in all locales |

## Decisions

- **On the finished frame, before vignette and grain**: sharpening acts on what the user sees, and
  grain is added last so it is neither sharpened nor smoothed.
- **Sharpness and definition add luma detail to every channel**, so edges do not get coloured fringes.
  Definition fades towards black and white, which it would otherwise clip.
- **Noise reduction smooths a channel towards its local average only where it differs a little**: a
  difference past an edge threshold is left alone (a weight from a table, not computed per pixel).
- **Radii scale with the long edge** from their size at 1600 px, so preview and save match; a box blur
  needs a whole-pixel radius, so they agree to within that rounding.
- **8-bit, one channel at a time**: the blur's buffers are a frame's size in bytes, not floats, so a
  full-resolution save does not hold several float frames.
- Speed: the blur's cost grows with the pixel count, not the radius. To measure it, time
  `applyDetail` with all three on over a preview-size and a full-size frame with `npx tsx`.
