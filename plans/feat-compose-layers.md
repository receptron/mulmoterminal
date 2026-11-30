# feat: a layer compositor, composeLayers (part 1 of #3675)

## Goal

The first of #3675's three parts: the document model, its rendering (image, fill, shape, text) and
export, and the agent's tool. The card shows the composition and exports it; arranging layers by
hand (the layer panel and handles) is part 2, blend modes and per-layer tone adjustments part 3.

## Shape

A new local plugin, `plugins/composeLayers/`, built like `retouchPhoto`:

| File | Role |
|---|---|
| `colour.ts` (pure) | `#rgb` / `#rrggbb` / `#rrggbbaa` read strictly into one lower-case spelling |
| `layers.ts` (pure) | the four layer kinds and their normalisers: box, rotation, opacity, visibility, and each kind's own fields |
| `composition.ts` (pure) | the document: size, background, layers; names made unique; the guard for a stored card |
| `layout.ts` (pure) | where an image is drawn in its box (cover / contain / stretch, after its crop), text broken into lines for a box width, gradient end points |
| `render.ts` | draws a document on any 2D context at a scale: the one function the preview and the export both use |
| `canvasExport.ts` | loads the image layers through the one-file grant, renders at 1x / 2x, downloads PNG or JPEG |
| `execute.ts`, `toolDefinition.ts`, `index.ts`, `server.js`, `definition.js` | the tool, as `retouchPhoto` has them |
| `View.vue`, `i18n/*`, `style.css` | the card |

Plus the app's lists: `plugins.json` (local), `toolGroups.ts` (render, auto-allowed), `GuiPanel.vue`
(the tool's one-line description), and features en / ja.

## Decisions

- **Tool name `composeLayers`**, one card per document `title` (a later call with the same title
  replaces the card); untitled documents each get their own card.
- **Layers are listed bottom first**, in paint order: the last one is on top. The schema says so once.
- **Every layer has a box** (`x`, `y`, `width`, `height` in canvas pixels) and turns about its centre
  by `rotation` degrees. An omitted box is the whole canvas, so a background fill is just `{kind: "fill"}`.
  A line runs across its box's width at its middle; `rotation` turns it.
- **Opacity 0..100 and `visible`** on every layer now; `blend` and `locked` wait for parts 3 and 2,
  where something uses them.
- **Out-of-range values are clamped, unreadable ones fall back**, as `retouchPhoto` does; a layer
  of an unknown kind, or an image whose path is not an absolute path to a photo type, is dropped and
  named in the result's message so the agent can fix it.
- **Names are unique**: a repeat gets ` 2`, ` 3`… so the agent can address every layer by name.
- **Fonts are generic families** (sans-serif, serif, monospace): what every browser has, so the
  preview and the export cannot differ by a missing font.
- **One renderer** for the preview and the export, drawing through the canvas 2D API at a scale; the
  export makes a canvas of the document's size times 1 or 2 and draws into it.
- **Size limits**: each side 1..4096 px, at most 50 layers; 2x export is offered only while it stays
  under the browser's canvas area limit.
- **PNG keeps transparency**; JPEG has no alpha, so a document without a background is put on white.
- The card hands nothing back yet: there is nothing the user can change until part 2.
