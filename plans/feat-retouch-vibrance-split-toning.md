# feat: vibrance and split toning in retouchPhoto (part of #3640)

## Goal

The two colour tools #3640 lists beside the ones already shipped: vibrance (saturation that spares
skin and colours already vivid) and split toning (a tint for the shadows, one for the highlights,
and a balance between them).

## Shape

| File | Change |
|---|---|
| `adjustments.ts` | six colour specs: vibrance, shadowTintHue / Amount, highlightTintHue / Amount, splitToningBalance (every neutral is 0) |
| `colour.ts` (new, pure) | `vibranceFactor`, `hueTint`, `splitToningTable`, the shared `luma` |
| `pixels.ts` | the mixing step applies saturation × vibrance around luma, then adds the split-toning shift for the pixel's luma |

## Decisions

- **One PR for both**: they are the same kind of step — a per-pixel mix after the per-channel lookup
  tables — in the same loop, so they share the code that decides whether a pixel needs mixing at all.
- **Vibrance scales the distance from grey by how muted the colour still is**, and skin-like colours
  (red above green above blue) take a share of it, so faces do not go orange.
- **Split toning adds a hue with its own luma removed**, so tinting never brightens or darkens; the
  shift is a 256-entry table by luma, built once per frame. The shadow tint fades out towards the
  crossing point and the highlight tint fades in after it; balance moves the crossing.
- **A hue does nothing at amount 0**, so a stored card missing these keys, or a hue left at any value
  while its amount is 0, changes nothing; the schema says the hues act only with their amount.
- **The shift is shrunk per pixel until no channel would clip** (`inGamutShare`), since clipping would
  change the luma the shift was built to keep: black and white stay as they are.
