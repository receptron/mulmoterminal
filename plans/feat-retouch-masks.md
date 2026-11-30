# feat: local adjustments with masks in retouchPhoto — the agent's masks (part of #3674)

## Goal

The first of #3674's three parts: the data model and the pipeline for masks, the gradient and the
ellipse shapes the agent places from its own look at the photo, and an overlay that shows where they
reach. The card's mask list, handles and per-mask sliders, and the brush, are the next two PRs.

## Shape

| File | Change |
|---|---|
| `masks.ts` (new, pure) | `Mask` (name, shape, adjustments), `normalizeMasks`, `isMasksShape`, `maskWeigher` / `maskWeight`, `applyMasks`, `maskCoverage`, `masksInWholeFrame` |
| `canvasRender.ts` | masks in `Tone`; applied first in the finishing passes; `paintMaskOverlay` |
| `retouchData.ts`, `execute.ts`, `toolDefinition.ts` | masks on the card, the result, the hand-back and the schema; `shownMasks` |
| `View.vue`, `i18n/` | a Show masks toggle and the overlay canvas; masks moved into the whole frame while the crop is edited |

## Decisions

- **In the finished frame**: masks are fractions of the frame after the geometry (like vignette and
  tilt-shift), applied first among the finishing passes so detail and effects act on the result.
  While the crop is edited the whole frame shows, so the masks are moved into it to stay put.
- **Light and colour only**: detail and effects depend on neighbours or position, so a mask takes the
  per-pixel adjustments; each is laid over the global result and blended in by the mask's weight.
- **Linear and radial shapes first**: the agent can place them from what it sees; the brush comes in
  the third PR, a segmentation model later.
- **A small schema**: a mask's adjustments are described as "the light and colour keys" rather than
  repeating every property — the definition is sent every turn.
- **Strict guard**: stored masks must be exactly what `normalizeMasks` makes (they are untrusted JSON).
