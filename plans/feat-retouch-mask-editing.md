# feat: editing masks on the retouchPhoto card (part of #3674)

## Goal

The second of #3674's three parts. The agent can already place masks (#3680); the user can now make,
change and remove them on the card: a mask list, handles on the photo for the selected mask, and the
light and colour sliders scoped to it. The brush is the third PR.

## Shape

| File | Change |
|---|---|
| `maskEditing.ts` (new, pure) | `maskHandles` (where each handle of a shape sits), `dragMaskHandle` (the shape with one handle moved), `invertShape`, `newMask` |
| `MaskHandles.vue` (new) | the selected mask's handles over the photo: pointer drags and arrow keys, one drag per pointer, as `CropOverlay` |
| `MaskPanel.vue` (new) | add a gradient / an ellipse, the list, and for the selected mask: name, invert, feather, delete, and its sliders |
| `View.vue` | masks become editable state: persisted in `viewState`, the overlay shows the selected mask, handles hidden while cropping or showing the original |
| `adjustments.ts` | `formatAdjustment`, shared by the global and the per-mask sliders |
| `i18n/*` | the panel's words, five locales |

## Decisions

- **Handles in the finished frame**, like the masks themselves. Radii are shares of the width (rx) and
  height (ry), so the handles are placed and dragged with the frame's aspect; the width handle also
  turns the ellipse (it sits on the long axis), the height handle only resizes.
- **A drag moves from the handle's true position**, not where it is drawn: a radius reaching past the
  frame has its handle drawn at the edge, and a drag from the drawn spot must not make the shape jump.
- **Invert**: an ellipse flips `invert`; a gradient swaps its ends, which is the same thing for it.
- **No handles while cropping** (the whole frame shows and the masks are moved into it) or while the
  original shows. Editing values stays possible.
- **The overlay shows the selected mask** when one is selected, all of them otherwise.
- **New masks** get a name that is not taken (`gradient 2`); the name is data the agent reads, so it
  is not translated. At `MAX_MASKS` the add buttons are disabled.
- Per-mask show/hide from the issue is the overlay for the selected mask; a stored "hidden" flag is
  not added.
