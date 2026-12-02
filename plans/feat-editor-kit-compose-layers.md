# feat: composeLayers drawn with the editor kit (#3763)

Third editor on `plugins/editorKit/`, after retouchPhoto (#3757) and drawVector (#3765).

## Change

- A toolbar: the composition's title (its area kept as the spacer when untitled, as in drawVector);
  Back to the agent's version and Send as icon tools; Save as PNG as the primary action.
- The composition on the dark stage; the panel holds image failures, the layer list, the selected
  layer's properties or the hint, and an Export section with Save as JPEG and 2x size.
- LayerPanel, LayerProperties and ToneSliders use the kit's classes and variables; the handles over
  the picture keep their colours.
- `followsAppearance`; one new string per locale (`export`).

Every control, event and `data-testid` is kept.

## Tests

The composeLayers specs pass; a new spec pins the untitled title area; the kit spec covers this
plugin's stylesheet. Real app: composeLayers called over MCP on a scratch server and screenshotted.
