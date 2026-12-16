# fix #4092: a POSIX name starting `~\` is not folded into a home path

## The defect

On a POSIX cell a `\` is part of a file name, so `~\.\a.md` printed in a cell at `/proj` is one file
in `/proj`. `pathWithinCwd` / `rebaseOutsideCwd` folded every `\` to `/` first, which made it
`~/./a.md`, then `~/a.md`, a home-directory path. The click (pane, Open in Files, a tab) then asked
for `cwd=~/&path=a.md` and read, and could save, the home directory's `a.md`. The server's #4088
check could not help: the original spelling was gone before any request was built.

## Decision (from the user)

Fix only the backslash case. A printed `~/a.txt` keeps opening the home directory's file, as a shell
reads it; that half of #4092 is by design.

## Change

`src/composables/pathWithinCwd.ts`: on a POSIX root, a token whose part under the root starts with
`~\` keeps its backslashes (`slashed`). `pathWithinCwd` and `rebaseOutsideCwd` both use it, so the
name stays a path under the cell, sent as `cwd=/proj&path=~\.\a.md`. The server's in-root check
(`inRootClash`) already refuses that when the cell has a `~` folder or an entry spelled like it, and
a shell reads `~\…` the same way (no tilde expansion without a following `/`). Windows roots, where
`\` separates, are unchanged.

## Verified

- Differential: the old and new `pathWithinCwd`, `rebaseOutsideCwd` and `underRootAsWritten` over
  generated tokens and seven roots (POSIX, Windows, `~`). Every difference is a POSIX token whose part
  under the root starts with `~\`.
- `test/src/composables/pathWithinCwd.spec.ts`: the issue's spellings, absolute and relative; `~/` and
  Windows unchanged; a generated property; `~\a.md/..` read as the root itself.
- `test/src/composables/tildeBackslashLink.spec.ts`: a terminal link's request carries the cell's
  directory and the name as written.
- Reverting either `pathWithinCwd` or only `rebaseOutsideCwd` turns a test red.
