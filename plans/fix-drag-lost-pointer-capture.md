# fix: a drag whose pointer capture is lost ends and is kept

Follows a review finding on #3727 (fixed there for `plugins/editVideo/Timeline.vue`).

## The defect

Every drag component in the graphics plugins takes its gesture with `setPointerCapture` and lets go of it only on
`pointerup`, `pointercancel` or unmount. Capture can also be lost with neither event — `releasePointerCapture`, or the
browser releasing it implicitly — and the browser then sends only `lostpointercapture`. Nothing listens for it, so the
gesture stays held: the "one pointer owns the drag" guard refuses every later press, and the edit is neither committed
nor cancelled. `src/composables/dragSplitter.ts` already ends its drag on `lostpointercapture`.

## Sites

Every `setPointerCapture` under `plugins/` and `src/` (grep):

- `plugins/animateVector/Timeline.vue` — the ruler (scrub) and the keyframe marks (keyframe drag)
- `plugins/composeLayers/LayerHandles.vue`
- `plugins/drawVector/PointEditor.vue`, `TransformHandles.vue`, `PenLayer.vue`
- `plugins/retouchPhoto/MaskHandles.vue`, `CropOverlay.vue`, `BrushCanvas.vue`
- `src/composables/dragSplitter.ts` — already handles it; untouched

## Fix

On each element that carries `@pointerup`, bind `@lostpointercapture` to the same handler. That element is either the
capturing element or the ancestor the captured `pointerup` already bubbles to, and `lostpointercapture` bubbles the same
way, so one listener covers every capturing child. A capture lost without a release ends the gesture as a release does:
what was dragged is kept, as unmount keeps it.

Every pointerup handler already starts with the ownership check (`owns` / `pressing === pointerId`) and clears the
gesture before committing, so the `lostpointercapture` that follows a normal release finds no gesture and does nothing.
No commit path needs to change, and a one-attribute change per site does not warrant a shared helper.

## Tests

One spec per component, in its existing spec file: start a drag, dispatch a bubbling `lostpointercapture` from the
element that took the capture with no `pointerup`, assert the edit was committed, then assert a new drag starts. Each is
proved to fail with that component's listener removed.

## Not covered

- When the capturing element is removed from the document, browsers fire `lostpointercapture` at the document, not at
  the element; that case is left to unmount, as before.
- No real browser is run; jsdom stands in.
