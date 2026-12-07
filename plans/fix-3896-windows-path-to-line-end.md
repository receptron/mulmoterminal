# fix: a Windows drive path that runs to the line end links whole (#3896)

## Problem

In a Windows cell, a drive path printed on its own line after a label or as a list item does not
link when a folder or file name holds a space or `【】`. A token stops at both, and the path is not
enclosed, so the #3246 enclosed-path rule does not apply either.

## Change

Taken from the reporter's fork (highfar-projects/mulmoterminal 73b872e30, 022608d7b):

- With `windowsPaths`, a drive path (`X:\` / `X:/` at a word start) that runs to the end of the
  line is linked whole: `findPathsToLineEnd` / `pathToLineEnd` in
  `src/composables/terminalFilePathLinks.ts`. Trailing spaces and periods are trimmed, a `:12`
  location is kept. It is refused when an earlier word ends in an extension, a later word starts an
  argument (a flag, a path, a drive), words follow the extension, or the path holds punctuation
  that ends a token (`C:\a.md;D:\b.md` stays two paths) or a character no Windows name may hold (`<>|*?`,
  a tab). Brackets are kept on purpose: `Program Files (x86)` and `【様】案内.xlsx` are the point of #3896.
- "Ends in an extension" is now read after the location is split off (`wordEndsInFileExtension`),
  so `a.ts:12` counts as a file word.

## Decisions

- **The drive counts as a new argument only in a Windows cell.** The fork added `[A-Za-z]:[\\/]` to
  the shared `STARTS_ARGUMENT`, which also changed enclosed paths in POSIX cells
  (`'/tmp/a b C:/c.md'` stopped linking). The issue says POSIX is unchanged, so POSIX keeps the old
  pattern and the drive alternative is in `STARTS_ARGUMENT_OR_DRIVE`, used for Windows cells.
- **The location-aware extension check applies everywhere.** It is a fix in both kinds of cell:
  `'/w/a.ts:12 b/c.md'` was one link to a file that does not exist, and is now two.

## Verification

- Specs for the line-end rule (from the fork) and for both decisions above; each new spec goes red
  when its rule is reverted.
- The old file run beside the new one over generated lines: POSIX lines differ only in the two
  shapes named above.
