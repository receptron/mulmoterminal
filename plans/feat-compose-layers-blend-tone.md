# feat: blend modes and per-layer tone in composeLayers (part 3 of #3675)

## Goal

The last of #3675's three parts: every layer can be blended onto what is under it (multiply, screen,
overlay, …), and an image layer can carry its own light and colour adjustments, the same ones
`retouchPhoto` applies.

## Shape

| File | Change |
|---|---|
| `layers.ts` | `blend` on every layer (written only when not `normal`); `adjustments` on an image layer (the light and colour keys `retouchPhoto`'s masks take, written only when it has any) |
| `retouchPhoto/masks.ts` | `maskAdjustments` exported: the one reader of "the light and colour keys, in their ranges" |
| `tone.ts` (new, pure) | the canvas operation for a blend mode, and the key a toned copy of a photo is cached by |
| `render.ts` | sets the layer's blend mode; draws an image layer from the source it is given for that layer |
| `canvasExport.ts` | toned copies of a photo, cached by path, size and adjustments; the preview uses a reduced copy, the export the full photo |
| `LayerProperties.vue`, `ToneSliders.vue` (new) | a blend-mode choice for every layer; the adjustment sliders for an image layer, labelled with `retouchPhoto`'s own words |
| `toolDefinition.ts` | `blend` and `adjustments` |
| i18n, docs | five locales; features en / ja |

## Decisions

- **The 2D canvas's own blend modes** (`globalCompositeOperation`): the sixteen separable and
  non-separable modes it has, `normal` being `source-over`. The preview and the export blend the same
  way because they are the same call.
- **Only light and colour** for a layer's tone, as for a mask: detail and effects depend on a pixel's
  neighbours and position, which a layer that is scaled, cropped and turned does not keep. No filter looks.
- **Stored only when used**, so documents from parts 1 and 2 still pass the stored-card guard.
- **The preview tones a reduced copy; the export tones the full photo.** Tone curves do not commute with
  resampling, so fine edges can differ slightly between the two, exactly as in `retouchPhoto`, whose preview
  has always toned its reduced pixels and whose save tones the full ones. Toning the full photo on every
  slider move would make the sliders slow on a large photo.
- **The tone is applied to the photo before it is placed**, on a copy: at most the preview's size
  for the card (so a slider stays live), the full photo for the export. Copies are cached by the photo
  as loaded and the adjustments, so moving a layer does not recompute its pixels, and a photo loaded again is toned again.
