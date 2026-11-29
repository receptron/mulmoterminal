# feat: light adjustments in retouchPhoto (part of #3640)

## Goal

The light group phone editors have: brightness, brilliance, black point and white point join
exposure, highlights, shadows and contrast, and the sliders are grouped as Light and Colour. Filters
are the next PR; detail and effects stay open in #3640.

## Shape

| File | Change |
|---|---|
| `adjustments.ts` | four new specs and a `group` on each; listed light first |
| `pixels.ts` | the tone curve as a chain of steps: exposure, levels (black/white point), highlights/shadows, brilliance, brightness, contrast |
| `retouchData.ts` | stored adjustments may lack a key (read as neutral); `shownAdjustments` always normalizes |
| `View.vue`, `i18n/` | group headings (Light, Colour, and Orientation for the straighten slider) and the new labels |

## Decisions

- **Every step of the curve is non-decreasing on its own**, so their composition never swaps two tones
  — the existing generated monotonicity test covers the new adjustments with no change, and fails if
  brilliance's range is raised past what keeps its step monotonic.
- **Brilliance is a whole-picture approximation** (lift the shadows, hold back the highlights), not
  the local-contrast tool it is in phone editors; that needs a neighbourhood pass, which is the
  detail work #3640 leaves for later.
- **Brightness is a gamma curve on 0..1**: it moves the midtones and leaves black and white in place,
  which is what tells it apart from exposure. Tones outside 0..1 pass through, so exposure's headroom
  still reaches contrast.
- **A stored card may lack an adjustment**, like a missing geometry field, so a card saved before these
  existed still draws.
