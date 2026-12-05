# Fix: storyboard Edit tab fields unreadable on a dark theme

## Problem

On a dark theme (e.g. midnight) the MulmoScript pane's Edit tab draws its fields and Inspector
labels in the host's light text colour on beat-editor's white surfaces. beat-editor painted the
surfaces but set no text colour, so form controls inherited the theme's foreground through the
preflight's `color: inherit`.

## Fix

Fixed upstream; this repo only takes the versions that carry it:

- `@mulmocast/beat-editor` 2.0.1 puts `text-stone-900` on its editor roots (receptron/mulmocast-beat-editor#100).
- `@mulmoclaude/mulmoscript-plugin` 8.0.1 is rebuilt on 2.0.1, so the `style.css` this repo
  injects into the pane's shadow root carries the `.text-stone-900` rule (receptron/mulmoclaude#3794).

Both halves are needed: the class comes from the host's beat-editor (it is external to the plugin
JS), the rule from the plugin's prebuilt CSS.

## Verification

Run in the app via the `verify-mulmoterminal` skill: open a Shell cell, call `presentMulmoScript`
over `/api/mcp/<id>`, expand the pane, open the Edit tab, and read the computed colour of every
field and label in the Inspector on the midnight theme, before and after the bump.
