# feat: drawVector drawn with the editor kit (#3763)

Second editor moved onto `plugins/editorKit/` after retouchPhoto (#3757).

## Change

- A toolbar: the drawing's title; the three modes (select, edit points, pen) as icon tools, with
  the point actions (remove point, open / close the path) and "Done" for the pen beside them; Back
  to the agent's version and Send as icon tools; Save as PNG as the primary action.
- The drawing on the dark stage; the panel holds the hint, the object tree, the align bar, the
  paint controls, and an Export section with Save as SVG and the PNG width.
- ObjectTree, PaintControls, AlignBar and PointEditor use the kit's classes; the handles drawn over
  the picture keep their colours.
- `followsAppearance`; one new string per locale (`export`).

Every control, event and `data-testid` is kept. Icon tools keep their words in a visually hidden
span and in `title`.

## Tests

The drawVector specs pass unchanged; `test/scripts/style-editor-kit.spec.ts` now checks the
drawVector stylesheet imports and scans the kit. Real app: drawVector called over MCP on a scratch
server and screenshotted.
