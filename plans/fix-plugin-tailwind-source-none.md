# fix: the generate-image card's Tailwind layer scans only the plugin dists it names (#3641)

## What happened

`src/plugin-tailwind.css` is compiled for the `@mulmochat-plugin` cards (generate-image and its peer
ui-image) and injected into their shadow root. It said `@import "tailwindcss";` with two `@source`
lines. In Tailwind v4 `@source` ADDS a directory and does not turn automatic detection off, so the
stylesheet also scanned the whole app and carried every utility MulmoTerminal itself uses.

## Change

- `@import "tailwindcss" source(none);`, the same shape the local plugins' stylesheets
  (`plugins/*/style.css`) already use. The comment says why.

## Verification

- Compiled the stylesheet with `@tailwindcss/node` + `@tailwindcss/oxide` both ways (script in the
  PR): the output after the change is a strict subset of the output before, and every class the two
  plugin dists use still has a rule. The dists bind no classes dynamically.
- Real app, scratch server, with the image backend pointed at a local stub through
  `GOOGLE_GEMINI_BASE_URL` (no request leaves the machine): called `generateImage` over MCP on a
  build of `main` and on a build of this branch. Every element in the card's shadow root has the
  same computed styles on both, and the two card screenshots are byte-identical.
- `test/scripts/tailwind-source-none.spec.ts`: every tracked stylesheet under `src/` and `plugins/`
  that imports Tailwind and names an `@source` turns automatic detection off.
