# feat: animateVector drawn with the editor kit (#3763)

Moves animateVector onto `plugins/editorKit/`. retouchPhoto (#3757) and drawVector (#3765) are already on it.

## Change

- A toolbar: the animation's title (the area stays as a spacer when untitled); Back to the agent's
  version and Send as icon tools; Save as animated SVG as the primary action.
- The frame on the dark stage. The panel holds the keyframe controls (or the hint) and an Export
  section with Save this frame as SVG, Save as video and the video problem.
- The transport (play, time slider, time, loop) and the timeline run the card's full width under
  the stage and panel: keyframes need more width than the side panel has.
- Timeline and KeyframeControls use the kit's classes and variables; the play head stays red.
- `followsAppearance`; one new string per locale (`export`).

Every control, event and existing `data-testid` is kept; `animate-card` and `animate-title` are new.

## Tests

The animateVector specs pass, with one new spec for the untitled title area.
`test/scripts/style-editor-kit.spec.ts` now also checks the animateVector stylesheet.
Real app: animateVector called over MCP on a scratch server and screenshotted.
