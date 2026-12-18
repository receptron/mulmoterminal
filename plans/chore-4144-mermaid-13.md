# chore: mermaid 13 (#4144)

mermaid 13 was held back in the dependency update (#4140) because its `dist/` layout no longer
passes the preview's asset allowlist. The shared packages moved first (receptron/mulmoclaude#3891:
`@mulmoclaude/markdown-utils` 4, `@mulmoclaude/markdown-plugin` 9, `@mulmoclaude/core` 7.15, which
drop the theme/layout/look pin); this moves MulmoTerminal onto them and onto mermaid 13.

## What 13 changed that this repo depends on

- **Chunk layout.** The ESM entry `mermaid.esm.min.mjs` imports `./chunks/chunk-*.mjs`, and the
  modules mermaid loads by name at run time (a diagram type, a theme's specs, a layout) sit beside
  them in `chunks/` as `diagram-class.mjs` and the like. The unminified build's chunks moved to
  `chunks/esm/`. 12 kept the minified chunks one folder deeper, under `chunks/mermaid.esm.min/`.
- **The single-file build starts drawing on its own.** `mermaid.min.js` loaded into a page that has
  already finished loading renders every `.mermaid` element in a microtask. The PDF page's placeholders carry that class, so 13 rendered
  them first, and the drawing then read each SVG's text back as diagram source: every diagram in
  the PDF failed with "No diagram type detected".
- **Appearance.** 13 hard-codes its edge routing, so the pre-13 look cannot be reproduced; the
  Canvas's renderer (markdown-utils 4) no longer pins it.

## Change

- `server/files/mermaidAssets.ts` — the allowlist accepts the ESM entry, or one module directly in
  `chunks/` whose name has no `/` and no `.` before `.mjs`. Nothing deeper (so not the unminified
  build), no source map, no declaration.
- `server/files/previewMermaid.ts` — `mermaid.initialize` no longer passes `layout` / `look`; the
  Preview and the PDF draw with 13's own appearance, as the Canvas does.
- `server/backends/plugins/markdown-pdf.ts` — the bundle is injected as one script with
  `mermaid.initialize({ startOnLoad: false })` appended, so the switch is made before the build's
  microtask runs. A second script would run after it.
- Dependencies: `mermaid ^13`, `@mulmoclaude/markdown-utils ^4`, `@mulmoclaude/markdown-plugin ^9`,
  `@mulmoclaude/core ^7.15`.

## Tests

- `mermaidAssets.spec.ts`: every module the ESM entry imports and every module directly in
  `chunks/` is served; a set of refused shapes includes the unminified chunks, the 12 folder, a
  source map, a dotted name, a climb. The single-file build is run in a child process and must set
  `globalThis.mermaid.render` (13 no longer assigns it as a literal the old text match could find).
- `previewMermaid.spec.ts`: `mermaid.initialize` gets exactly the four options it needs.
- `markdownPdf.spec.ts`: the injected script is the bundle followed by the `startOnLoad` switch.

## Verified in a real browser

Preview (light and dark), PDF export and Canvas over one document holding eight diagram types and
one broken fence: every diagram drawn, the broken one shows its error, no failed request, no console
error. Before the PDF change the same run drew none of them.
