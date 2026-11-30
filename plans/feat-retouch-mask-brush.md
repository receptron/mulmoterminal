# feat: a brush mask in retouchPhoto (part of #3674)

## Goal

The third of #3674's three parts: a mask painted on the card. Add a brush mask, paint where it applies
with a chosen size and softness, erase with the same brush, and give it its own light and colour values
like the gradient and the ellipse.

## Shape

| File | Change |
|---|---|
| `brush.ts` (new, pure) | the brush's alpha map: run-length text encoding and its strict decode, an empty map for a frame, painting a stroke (add or erase), sampling a weight, inverting, and moving it into the whole frame while the crop is edited |
| `masks.ts` | a third shape, `brush`: `{kind, columns, rows, alpha}`; normalised, weighted and moved like the others |
| `maskEditing.ts` | `newMask("brush", masks, aspect)`, no handles for a brush, invert flips the map |
| `BrushCanvas.vue` (new) | the paint layer over the photo for the selected brush mask: one stroke per pointer, kept on release, a circle showing the brush |
| `MaskPanel.vue`, `View.vue` | **Add brush**; for a brush: size, softness and **Erase**; the paint layer instead of handles |
| `toolDefinition.ts` | `brush` in the kind enum, and one clause: painted on the card, pass it back unchanged |
| `i18n/*`, docs | the words, five locales; features en / ja |

## Decisions

- **A low-resolution alpha map in the finished frame**, as the issue says: at most 64 cells on the long
  side, the cells shaped to the frame. Sampled bilinearly, so a coarse map still fades smoothly.
- **Stored as run-length text** (`value x count`, comma separated): a stroke is mostly empty cells, so
  the map stays small in `viewState` and in the hand-back the agent reads. The decode is strict (total
  equals the cell count, values 0..255), and an unreadable map drops the mask as an unknown shape does.
  The encoding is canonical (adjacent equal runs merged), so the stored-shape guard can compare.
- **The agent does not paint.** It reads a brush in the hand-back and passes it back unchanged; the schema
  says so in one clause, to keep the definition small.
- **Painting replaces handles** for a brush mask; it is hidden while the crop is edited or the original
  shows. While cropping, the map is resampled into the whole frame for the preview only.
- **Add takes the larger of the dab and the cell; erase the smaller of the cell and the dab's opposite**,
  so going over a stroke again does not darken its edge, and erasing softens as painting does.
- **Brush size, softness and erase are the card's tools, not data**: they are not saved.
- Painting is with a pointer; a keyboard has no painting gesture. The brush mask's values, name, invert
  and delete are reachable from the keyboard as for the other masks.
