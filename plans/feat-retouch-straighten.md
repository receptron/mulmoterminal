# feat: straighten in retouchPhoto (part of #3639)

## Goal

The agent sees a tilted horizon or vertical, measures the angle, and passes a straighten value; the
card shows the photo turned level with no blank corners, and the user fine-tunes it with a slider
while a level grid is shown. Rotate 90°, flip, crop and perspective from #3639 are left for later PRs.

## Shape

| File | Change |
|---|---|
| `geometry.ts` (new, pure) | `GEOMETRY_SPECS` (straighten, -45..45 degrees), `normalizeGeometry`, `isGeometryShape`, `coverScale`. |
| `retouchData.ts` | `geometry?` on the card data; `shownGeometry` (user's viewState over the agent's); hand-back text carries both sets. |
| `execute.ts`, `toolDefinition.ts` | A `geometry` argument, normalized like `adjustments`, echoed in `data` and `jsonData`. The prompt fixes the sign and asks for the measured tilt in `note`. |
| `canvasRender.ts` | Tone first, then the frame is drawn turned about its centre and enlarged by `coverScale`; the preview and the full-resolution save take the same path. |
| `View.vue`, `i18n/` | A straighten slider in the same grid as the tone sliders; a 3x3 level grid while it has focus. |

## Decisions

- **Separate `geometry` object, not another adjustment.** Tone values are per-pixel LUT inputs and
  geometry is a transform; the later geometry edits of #3639 (rotate, flip, crop, perspective) join
  this object. It is optional on stored card data, so a card written before it existed still draws,
  upright; a value that is present must be finite and in range, as for adjustments.
- **The output keeps the original's size and aspect ratio**, as phone editors do: the photo is
  enlarged by the smallest scale that covers the frame (`cos|θ| + sin|θ| · max(w/h, h/w)`), so the
  crop is the largest centred rectangle of the original aspect ratio. `test/plugins/retouchPhoto/geometry.spec.ts`
  checks both "no blank corner" and "no smaller scale would do" over generated sizes and angles.
- **Sign: positive turns the picture clockwise** (canvas `rotate` on a y-down surface). The tool
  prompt spells out which way a horizon running down to the right needs, because the agent gets this
  wrong more easily than the magnitude.
- **"Show the original" shows the untouched photo**, geometry included.
