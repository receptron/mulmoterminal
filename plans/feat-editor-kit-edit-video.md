# feat: editVideo drawn with the editor kit (#3763)

The fourth editor moved onto `plugins/editorKit/`, after retouchPhoto (#3757), drawVector (#3765) and
composeLayers (#3767).

## Change

- A toolbar with:
  - the video's file name, with the whole path as its tooltip;
  - the clip actions as icon tools: split at the play head, move earlier, move later, delete;
  - Back to the agent's version and Send, also icon tools.
- No primary action: editVideo saves no file. A labelled Send button squeezed the file name out of the
  narrow Canvas pane.
- The video on the dark stage, with the text overlay.
- Right under the video, as in a video editor:
  - play;
  - the time slider, a kit slider filled up to the play head (`rangeFill`);
  - the time label;
  - the timeline and its hint.
- The panel holds the clip list and the text editor.
- Timeline and TextEditor use the kit's classes and variables:
  - the play head stays red;
  - the "after the end" warning takes the theme's `--warn`.
- `followsAppearance`. No new strings.

Every control, event and `data-testid` is kept. The toolbar shows the video's file name, with the full path as its tooltip, as retouchPhoto does; the card used to show the full path. The stage is not sticky here (unlike the other editors), so it cannot scroll over the transport under it. Icon tools keep their words in a visually hidden
span and in `title`.

## Tests

- The editVideo specs pass.
- A new spec checks the toolbar title: the file name, with the path as the tooltip.
- `test/scripts/style-editor-kit.spec.ts` now checks the editVideo stylesheet too.
- Real app: on a scratch server, editVideo was called over MCP with a generated test video, and the
  card was screenshotted.
