# feat: a shared dark editor kit, and retouchPhoto drawn with it (#3756, step 1 of 2)

## Why

The editor plugins drew a white card inside the dark Canvas, with browser-default sliders, rows of
bordered text buttons and one long column of controls. The user asked for a commercial-grade look.
Agreed direction: a dark editor that follows the app theme; first the shared kit and retouchPhoto,
then the other editors one PR each once this is seen.

## Change

- `plugins/editorKit/kit.css`: component classes for the editors (`ek-root`, toolbar and icon
  buttons, a primary action, secondary buttons, a stage, a side panel with tabs, foldable sections,
  slider rows, inputs, a screen-reader-only label). Colours are the app's theme variables, which are
  inherited into the plugin's shadow root, with the default theme's values as fallbacks. A container
  query puts the panel beside the picture once the card is at least 760px wide; below that it
  stacks, with the picture stuck to the top as before.
- `plugins/editorKit/rangeFill.ts` (pure): which part of a slider's track to colour, from its resting
  value to the current one, so the sliders that were moved stand out.
- retouchPhoto:
  - a toolbar with the file's name (full path as the tooltip), Auto, Show masks, Before, Back to the
    agent's values and Send as icon buttons, and Save as the primary action;
  - the photo on a dark stage; the controls in four tabs (Adjust, Filters, Crop & rotate, Masks),
    every tab kept mounted (`v-show`) so nothing is lost by switching;
  - `followsAppearance`, so the frame stops painting a white surface under the card;
  - one new string per locale for the tab bar (`tabs.label`, `tabs.adjust`, `tabs.geometry`).

Every control, value, event and `data-testid` is the one it was. Icon buttons keep their words in a
visually hidden span, which is their accessible name and what the specs find them by, and in `title`.

## Tests

- `test/scripts/style-editor-kit.spec.ts`: the kit takes the theme's variables, keeps the stage
  sticky while stacked and side by side once wide, and hides an icon button's words only from sight.
- `test/plugins/editorKit/rangeFill.spec.ts`: either side of rest, at rest, clamping, no span, NaN.
- `test/plugins/retouchPhoto/View.spec.ts`: tabs switch and stay mounted; the title is the file's
  name with the path as tooltip. Thumbnails are found by `data-retouch-thumbnail` instead of a size
  class, and the stage by `ek-stage` instead of `sticky top-0`.
- Real app: retouchPhoto called over MCP on a scratch server and screenshotted in the right pane, in
  the expanded Canvas, on every tab, and under the `daylight` theme.
