# feat: a vector drawing tool, drawVector (part 1 of #3676)

## Goal

The first of #3676's three parts: a document of named vector objects (paths, rectangles, ellipses,
lines, polygons and stars, text, groups), drawn on the card, exported as SVG and as PNG at a chosen
size, with the agent's tool and select / move / scale / rotate on the card. Point editing and the pen
are part 2; align / distribute, the object tree panel and the fill / stroke controls are part 3.

## Shape

A local plugin, `plugins/drawVector/`, built like `composeLayers`:

| File | Role |
|---|---|
| `objects.ts` (pure) | the object kinds, their normalisers (recursive for groups), and the limits |
| `drawing.ts` (pure) | the document: view box size, background, objects bottom first; names unique across the whole tree; the stored-card guard |
| `svg.ts` (pure) | the drawing as an SVG document string: what the card shows and what the SVG export saves |
| `bounds.ts` (pure) | an object's box in its own coordinates and on the drawing, and which top-level object is under a point |
| `transformEditing.ts` (pure) | a drag of an object's body, corner or rotate handle, and the card's whole-document edits |
| `drawingData.ts`, `identity.ts` | what the card shows (the user's edit in `viewState`, else the agent's), the hand-back text, the card identity by title |
| `vectorExport.ts` | SVG download, PNG at a chosen width drawn from the same SVG |
| `TransformHandles.vue`, `View.vue` | the drawing with handles over it; export, send, reset |
| `execute.ts`, `toolDefinition.ts`, `index.ts`, `server.js`, `definition.js`, i18n | as the other local plugins |

## Decisions

- **Tool name `drawVector`**, one card per `title`.
- **Every object sits at its (x, y) and turns and scales about that point**: `translate(x y) rotate(r)
  scale(sx sy)`. A rectangle, an ellipse and a polygon are centred on it; a path's points, a line's ends
  and a group's children are in the object's own coordinates. One rule for every kind keeps the handles,
  the bounds and the SVG agreeing.
- **The SVG is built from the normalised data as a string**, every text escaped and every number and
  colour already validated, and shown as an `<img>` of that string: the card and the export are the
  same bytes, and nothing in the drawing can run in the page.
- **PNG is drawn from that SVG** at a width the user picks (the height follows the view box), within
  the browser's canvas area limit.
- **Names are unique across the whole tree**, so the agent can address any object by name.
- **Selection and transform work on top-level objects in part 1**: a group moves as one. The object
  tree that reaches inside groups is part 3.
- **Text bounds are estimated** (characters x size x a fixed advance), since the pure code cannot
  measure a font; they only size the selection box.
- Limits: view box sides 1..8192, at most 300 objects in all, groups 8 deep, 500 points per path.
