# feat: minimal retouchPhoto (#3637)

## Goal

The agent retouches a photo by choosing adjustment values; the Canvas shows the result; the user
fine-tunes it with sliders and hands the values back. The agent operates the edit, it does not
redraw the photo.

## Shape

An in-tree local plugin, `plugins/retouchPhoto/`, enabled by `plugins.json` `local`:

| File | Role |
|---|---|
| `adjustments.ts` | The adjustment set: names, ranges, defaults, `normalizeAdjustments` (clamp, fill defaults, drop unknown keys). Pure. |
| `pixels.ts` | `applyAdjustments(rgba, adjustments)` — the per-pixel transform, in place. Pure, used by both the preview and the full-resolution save. |
| `execute.ts` | Validates the tool arguments and builds the `ToolResult`. Pure. |
| `retouchData.ts` | The card's data shape and guard, which values the card shows (the user's `viewState` over the agent's), the hand-back text, the download name. Pure. |
| `canvasRender.ts` | Browser side: load the photo through the grant, paint the preview, save the full-resolution JPEG. |
| `i18n/` | The card's words in every UI locale, kept with the plugin (passed to `useI18n({ messages })`) so they move with it if it becomes a package. |
| `toolDefinition.ts` | The `ToolDefinition` the agent sees. |
| `definition.js`, `server.js` | The two files the server's `loadLocal` imports; each only re-exports from the TS modules (the server always runs under tsx). |
| `index.ts`, `View.vue`, `style.css` | Frontend registration, the card, and its Tailwind layer (the card renders in a shadow root, so it needs its own compiled utilities, as `src/plugin-tailwind.css` does for the generate-image family). |

`retouchPhoto` joins the `media` tool group, beside `generateImage`.

## Decisions

- **Absolute values, not deltas.** Every call carries the whole adjustment set. The server-side
  `execute` of a local plugin receives only the arguments (no `currentResult`), and absolute values
  make each call reproducible on its own.
- **The image arrives through the one-file grant** (`POST /api/files/grant` with an absolute path),
  so a photo anywhere on disk works and no new route is added. The tool asks for an absolute path
  for that reason.
- **The agent looks at the photo itself** (Claude reads image files). No histogram is computed in
  this version.
- **Preview is downscaled** to a bounded long edge; the save re-runs the same transform on the
  full-resolution pixels and downloads a JPEG. Nothing is written by the server, and the original
  is never touched.
- **One card per image path**: `identityOf` returns the path exactly as spelled (no canonicalisation), so a later call with the same path
  replaces the earlier card.

## Out of scope

Generative edits, masks/local adjustments, crop/rotate, RAW, server-side save, a published package.
