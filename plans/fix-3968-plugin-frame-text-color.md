# fix: a plugin that follows the appearance inherits the browser's black text (#3968)

## Problem

In a dark theme, a `.md` opened on the Files pane's Canvas draws its paragraphs, list items and
table cells in black on the dark surface. Headings and links are fine.

`PluginFrame` stopped giving the shadow mount a colour when a plugin declares
`followsAppearance` (the plugin draws its own surface). The markdown plugin colours its headings
with `var(--text)` but leaves body text to inherit. The right pane's Canvas sets `text-fg` on its
scroller, so the text inherits the theme's colour there; the Files Canvas and the collection views
set nothing, so the browser default (black) inherits into the shadow root.

Measured in Chromium on a scratch server, dark theme: `h1` = `--text`, `p` / `li` / `td` =
`rgb(0, 0, 0)`. The collection overlay's shadow host also inherits `rgb(0, 0, 0)`.

## Fix

Decide the mount's surface in one place, `src/utils/pluginSurface.ts`, and have `PluginFrame`
apply it: a plugin that follows the appearance gets `color: var(--text)` (the token `text-fg`
resolves to) and no background; any other plugin keeps the light card.

The rule sits in the frame, not in each host, so every host — the right pane, the Files Canvas,
both collection views, and any later one — gets the same text colour without remembering a
utility class.

## Scope

- In: the text colour of the mount for `followsAppearance` plugins.
- Out: the light-card plugins (unchanged), and the plugins' own CSS.

## Verification

- `test/src/utils/pluginSurface.spec.ts` pins the rule.
- Scratch server, dark theme: the Files Canvas body text is `--text` after the fix (it was black
  before).
