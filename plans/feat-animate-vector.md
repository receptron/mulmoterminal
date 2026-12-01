# feat: animateVector — keyframe animation of a vector drawing (part 1 of #3715)

## Goal

The first of #3715's three parts: a document of a `drawVector` drawing plus keyframes per object, the
interpolation between keyframes, playback on the card, export as an animated SVG, and the agent's tool.
The timeline editing is part 2, video export part 3.

## Shape

A local plugin, `plugins/animateVector/`, reusing `drawVector`'s document and SVG:

| File | Role |
|---|---|
| `animation.ts` (pure) | the document: a drawing (read by `readDrawing`), a duration, a loop flag, and tracks of keyframes by object name; the stored-card guard |
| `interpolate.ts` (pure) | a property's value at a time (held before the first and after the last keyframe, eased between), and the drawing at a time |
| `animatedSvg.ts` (pure) | the animated SVG: each animated object wrapped in a `<g>` whose transform and opacity are SMIL animations sampled from the same interpolation |
| `execute.ts`, `toolDefinition.ts`, `index.ts`, `server.js`, `definition.js`, `identity.ts` | the tool, as the other plugins |
| `View.vue`, i18n | the drawing at the play head; play / pause, loop, a time slider; save the animated SVG |

## Decisions

- **Tool name `animateVector`**; the drawing part is exactly `drawVector`'s, so an agent can animate a
  drawing it made with `drawVector` by passing the same objects.
- **Animated properties**: x, y, rotation, scaleX, scaleY, opacity: an object's transform and its
  opacity. Each keyframe sets any of them; a property is interpolated only between keyframes that set it.
- **Easing belongs to the keyframe a segment starts from**: linear, ease-in, ease-out, ease-in-out (cubic),
  hold (the value stays until the next keyframe).
- **Rotation is not wrapped** while animating, so 0 to 360 turns once round rather than not at all; the
  drawn frame is then read like any drawing.
- **One interpolation for preview and export**: the card draws the frame at the play head from it, and the
  animated SVG samples it (several samples per segment, so the easing survives SMIL's linear steps). A hold ends
  with two samples at the same key time, the held value then the next: SMIL reads equal key times in a row as a
  jump, so the step is exact. Key times are written to six places, and two that print the same are one.
- **An animated object is drawn inside a `<g>`** carrying its animated transform and opacity, with the object
  itself drawn untransformed: its own static transform would otherwise fight the animation.
- Limits: duration 0.1..60 s, at most 50 keyframes per object, tracks only for objects that exist (others
  are named in the result's message).
