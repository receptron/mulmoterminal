# Characters of ambiguous width are drawn over the next one (#4306)

## Problem

The terminal gives `①`, `②`, `※` and `℃` one cell. Many CJK faces draw them two cells wide, so the right half covers the
character after them. The report names UDEV Gothic; the default font stack does the same on macOS, where these fall back to
a CJK face.

## Change

`rescaleOverlappingGlyphs: true` for every terminal. xterm has the option and the bundled canvas renderer implements it: a
glyph that takes one cell and is drawn more than half a cell too wide is narrowed to its cell. Emoji, powerline and Nerd
Font glyphs are never narrowed.

No setting: what is narrowed was unreadable before, or covered its neighbour.

## Left

- A glyph that overlaps by less than that keeps its shape, such as `※` in the default stack on macOS.
- The DOM renderer, the fallback when the canvas one cannot load, does not implement the option.
