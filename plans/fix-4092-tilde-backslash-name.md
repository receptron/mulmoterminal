# fix #4092: a POSIX name starting `~\` is not folded into a home path

## The defect

On a POSIX cell a `\` is part of a file name, so `~\.\a.md` printed in a cell at `/proj` is one file
in `/proj`. `pathWithinCwd` / `rebaseOutsideCwd` folded every `\` to `/` first, which made it
`~/./a.md`, then `~/a.md`, a home-directory path. The click (pane, Open in Files, a tab) then asked
for `cwd=~/&path=a.md` and read, and could save, the home directory's `a.md`. The server's #4088
check could not help: the original spelling was gone before any request was built.

## Decision (from the user)

Fix only the backslash case. A printed `~/a.txt` keeps opening the home directory's file, as a shell
reads it; that half of #4092 is by design. The raw route, which the Files pane also uses for its media
preview, gets the same in-root check as the browse routes (a narrow server change), rather than the
server ceasing to expand `~\` altogether.

## Change

- `src/composables/pathWithinCwd.ts`: on a POSIX root, a token that passes under the root through a
  name starting `~\` at any `/`-separated segment (`~\.\a.md`, `./~\.\a.md`, `d/../~\\a.md`,
  `/proj/./~\a.md`, `src/~\x/a.md`, `~\a.md/..`) keeps its backslashes (`namesTildeBackslashEntry`).
  `pathWithinCwd` and `rebaseOutsideCwd` both use it, so the name stays a path under the cell.
  Windows roots, where `\` separates, are unchanged.
- `src/composables/terminalLinkActions.ts`: Copy and Reveal read such a name as relative to the cell,
  not as a home path.
- `server/backends/files/files.ts`: the raw route refuses (`422`, `ambiguousWith`) a path starting
  `~` when the base has a `~` folder or an entry with that exact name, as the browse routes do. It
  still expands `~\` on POSIX when there is no such entry, as before. `entryKind` moved out of
  `files-browse.ts` into `server/files/entryKind.ts`, unchanged, so both routes use it.

A browse or raw request for a kept name still has its leading `~\` read from home by the server
when the cell has no clashing entry: what changes is that a cell that does have one is refused
instead of served the home file.

## Verified

- Differential: the old and new `pathWithinCwd`, `rebaseOutsideCwd` and `underRootAsWritten` over
  generated tokens and seven roots (POSIX, Windows, `~`). Every difference is a POSIX token with a
  segment under the root starting `~\`.
- `test/src/composables/pathWithinCwd.spec.ts`: the spellings reached directly, through `./`, through
  a cancelled directory and as absolute paths, each kept exactly; `~/` and Windows unchanged; a
  generated property of exact preservation; `~\a.md/..` read as the root itself.
- `test/src/composables/tildeBackslashLink.spec.ts`: from a printed line through `findFilePathLinks`
  to the pane path and the request.
- `test/src/composables/terminalLinkActions.spec.ts`: Copy of a POSIX `~\` name.
- `test/server/backends/files/files-raw-ambiguous.spec.ts`: the raw route refuses both clashes and
  still serves an ordinary file.
- Mutations, each red: deciding on the first segment only; keeping the `~\` prefix but folding later
  backslashes; reverting Copy/Reveal; removing the raw-route check.
