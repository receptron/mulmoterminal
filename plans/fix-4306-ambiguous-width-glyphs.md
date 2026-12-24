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

## Under the block cursor

The canvas addon draws the character under a block cursor on a layer of its own, straight from the font. The option does not
reach that draw, and when the cursor leaves, only its own cell is cleared. So `①` cut into the next character, and the cut
stayed.

`terminalCursorGlyph.ts` wraps that one draw:

- it is clipped to the cursor's cell, so nothing can be left behind;
- the glyph is narrowed when the text layer narrows it. The rule is xterm's, applied to the width of the glyph the text layer
  drew: a width measured from the font gives another answer for some characters, mostly in bold and italic;
- the text layer lets a glyph whose advance is wider than a cell run into a cell nothing was written in, so the cursor does
  not narrow it there either.

The addon has no public way to do this, and there is no newer release to move to, so the wrapper uses private names. When
the layer does not have them it warns and leaves the cursor as the addon draws it; when only the atlas is missing or unknown,
the glyph is clipped and not narrowed. A spec checks the names against the shipped addon, and the rule against xterm's own
function.

## Left

- A glyph that overlaps by less than that keeps its shape, such as `※` in the default stack on macOS.
- The DOM renderer, the fallback when the canvas one cannot load, does not implement the option.
