# feat: tilt-shift in retouchPhoto (part of #3640)

## Goal

The miniature look: a sharp band across the photo and everything outside it blurred, with the band's
position, width and angle adjustable, and a guide on the card while one of its sliders is in use.

## Shape

| File | Change |
|---|---|
| `adjustments.ts` | four effects specs: tiltShift (strength), tiltShiftPosition, tiltShiftWidth, tiltShiftAngle; every neutral is 0 |
| `tiltShift.ts` (new, pure) | `tiltShiftBand`, `tiltShiftWeight`, `tiltShiftGuideStyle`, `applyTiltShift` (one blur per channel, mixed in by each pixel's distance from the band) |
| `canvasRender.ts` | tilt-shift on the finished frame after detail, before vignette and grain |
| `View.vue`, `i18n/` | the guide (two dashed lines) while a tilt-shift slider has focus; labels in all locales |

## Decisions

- **One blur, mixed by distance**, rather than a blur whose radius grows with distance: a single box
  blur (from `detail.ts`) per channel keeps the cost at the pixel count, and the feathered mix reads as
  a gradual falloff.
- **The band is measured in frame heights**, along its normal, so it looks the same on the preview and
  the full-resolution save; the blur radius scales with the long edge as the detail radii do.
- **The guide and the blur share one band** (`tiltShiftBand`), and a generated test holds that the
  guide's edge is where the blur starts, at any position, width and angle.
- **After detail, before vignette and grain**: the band keeps what sharpening did, and grain is not
  blurred away outside it.
