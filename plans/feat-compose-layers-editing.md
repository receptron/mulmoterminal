# feat: the layer panel and handles in composeLayers (part 2 of #3675)

## Goal

The second of #3675's three parts: the user arranges the composition on the card, and the agent
continues from what they did. A layer panel (reorder by drag, show / hide, lock, rename, duplicate,
delete), move / resize / rotate handles on the selected layer, and the selected layer's properties.

## Shape

| File | Change |
|---|---|
| `layers.ts` | `locked`, written only when true, so a document stored before it existed still reads as stored |
| `boxEditing.ts` (new, pure) | a box's corners after its rotation, a drag of the body / a corner / the rotate handle, and which layer is under a point |
| `layerEditing.ts` (new, pure) | reorder, duplicate, delete and change a layer, every result read again through `readComposition` so it is always a valid document |
| `compositionData.ts` | the document the card shows (the user's from `viewState`, else the agent's) and the hand-back text |
| `LayerHandles.vue` (new) | the selected layer's outline with corner and rotate handles over the preview; a press on the picture selects the layer under it |
| `LayerPanel.vue` (new) | the list, top first, with drag to reorder, up / down buttons, visibility and lock toggles, duplicate and delete |
| `LayerProperties.vue` (new) | the selected layer's name, box, rotation, opacity and its kind's own fields |
| `View.vue` | holds the edited document, keeps it in `viewState`, **Send to the agent** and **Back to the agent's version** |
| `toolDefinition.ts` | `locked`, and one clause: continue from a document the user sends back |
| i18n, docs | five locales; features en / ja |

## Decisions

- **Every edit is re-read by `readComposition`**, so the card cannot hold a document the agent's
  call could not have produced: values clamped, names kept unique (a rename onto a taken name gets a number).
- **The panel lists the top layer first**, as layer panels do; the data stays bottom first.
- **Handles work in document pixels**: a pointer position is turned into the document's pixels from
  the preview's on-screen size, so the preview's scale never reaches the data.
- **Resizing keeps the opposite corner still**, in the layer's own turned frame; Shift keeps the
  proportions. Rotating follows the pointer around the centre; Shift snaps to 15 degrees.
- **A locked layer** shows its outline but no handles, cannot be picked on the picture, and its
  properties are read-only; it can still be shown, hidden, moved in the list and unlocked.
- **Arrow keys** on a focused handle move by 1 px (10 with Shift), resize a corner, or turn by 1
  degree (15 with Shift).
- **Colours** are edited with the browser's colour input, which has no alpha: picking a colour sets
  an opaque one.
- **The image's path is not editable** on the card: a new photo would need a new grant, which only
  the agent's call asks for. Its fit is.
