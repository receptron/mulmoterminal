# feat: vignette, fade and grain in retouchPhoto (part of #3640)

## Goal

The effects phone editors have that need no neighbourhood: a vignette (amount, midpoint, roundness),
fade and grain, under an Effects heading. Detail (sharpness, definition, noise reduction) and the
tilt-shift blur need a blur pass and are the next PRs.

## Shape

| File | Change |
|---|---|
| `adjustments.ts` | an `effects` group: vignette, vignetteMidpoint, vignetteRoundness, fade, grain (every neutral is 0) |
| `pixels.ts` | fade as the last step of the tone curve (black up, white a little down) |
| `effects.ts` (new, pure) | `applyEffects` over a finished RGBA frame: the vignette's shape, weight and effect, and repeatable grain |
| `canvasRender.ts` | the effects pass on the output canvas, after the geometry, for preview and save |
| `i18n/` | the Effects heading and five labels in all locales |

## Decisions

- **Vignette and grain run on the finished frame** (after rotate, straighten, flip and crop), because
  both depend on where a pixel ends up; fade is a tone and stays in the lookup tables.
- **Midpoint and roundness are -100..100 with 0 as the usual shape**, so every slider's neutral stays 0
  and "0 is unchanged" still holds for the tool and for a stored card missing a key.
- **Grain is repeatable and scales with the photo**: a hash of the cell's position, and cells grow
  with the long edge, so the preview and the full-resolution save show the same texture.
- **The vignette's weight is read from a table** over the distance's raised sum rather than computed
  per pixel, and per pixel rather than held as a frame-sized map, so a full-resolution save adds no
  frame-sized buffer of its own.
