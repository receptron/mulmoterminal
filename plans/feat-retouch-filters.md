# feat: filter looks in retouchPhoto (part of #3640)

## Goal

One-tap looks with an intensity slider, as phone editors have, built from the card's own adjustments
plus a per-channel curve. The looks are our own: no app's filter names or tuning.

## Shape

| File | Change |
|---|---|
| `filters.ts` (new, pure) | the presets (crisp, warm, cool, soft, faded, sunset, film, black and white, stark); `normalizeFilter`, `isFilterShape`, `filteredAdjustments`, `filterCurves`, `curveAt` |
| `pixels.ts` | `buildChannelLuts` / `applyAdjustments` take a filter's curves, mixed in by intensity after the tone curve |
| `canvasRender.ts` | preview and save take a `Tone` (adjustments + filter); `thumbnailPixels` for the filter row |
| `FilterRow.vue` (new) | a thumbnail per look (the photo as it is now, in that look) and the intensity slider |
| `retouchData.ts`, `execute.ts`, `toolDefinition.ts` | `filter` on the card, the result and the schema; `shownFilter` (the user's choice, "none" included, wins) |

## Decisions

- **A filter is a layer over the sliders, not values written into them.** #3640 said applying a filter
  sets the values; but an intensity slider has no clear meaning once the user moves a slider the filter
  also set. So the look's values, scaled by intensity, are added to the user's (each held to its
  range), and the sliders and the agent keep working on top. The card's viewState keeps the user's
  filter choice, with `null` meaning they chose none over the agent's.
- **Every look keeps tones in order**: its curves never fall, the mix with the straight line by
  intensity cannot either, and a generated test checks every look at random intensities over random
  adjustments.
- **The thumbnails show the photo as it is now** (the user's adjustments and geometry, uncropped) in
  each look at full strength, at a small size so the row stays cheap to redraw.
