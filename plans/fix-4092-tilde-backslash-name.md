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

- `common/tildeBackslashName.ts`: the one rule, `hasTildeBackslashSegment` — whether any `/`-separated
  segment of a path is a name starting `~\`.
- `src/composables/pathWithinCwd.ts`: on a POSIX root, a token with such a segment anywhere keeps its
  backslashes, and the cell's directory it is compared with is not folded either (a POSIX directory
  may hold a `\` too). So `~\.\a.md`, `./~\.\a.md`, `d/../~\\a.md`, `/proj/./~\a.md`, `/./proj/~\a.md`,
  `src/~\x/a.md`, `/other/~\x/a.md` and `~/docs/~\x/a.md` all keep the name. Windows roots, where `\`
  separates, are unchanged.
- `src/composables/terminalLinkActions.ts`: Copy and Reveal read a printed name STARTING `~\` as relative
  to the cell; a `~/` path stays a home path whatever its later names are.
- `server/files/mdImageSrc.ts`: a Markdown image reference with such a segment is not folded either,
  when the server's filesystem allows `\` in a name.
- `server/backends/files/files.ts`: the raw route refuses (`422`, `ambiguousWith`) a path starting
  `~` when the base it serves from (workspace, session or project) has a `~` folder or an entry with
  that exact name, as the browse routes do. `entryKind` moved out of `files-browse.ts` into
  `server/files/entryKind.ts`, unchanged, so both routes use it.

A browse or raw request for a kept name still has its leading `~\` read from home by the server
when the base has no clashing entry: what changes is that a base that does have one is refused
instead of served the home file.

Left alone: the document watcher's channel name still folds backslashes (`common/fileChannel.ts`).
It decides which change notifications a document hears, not which file is read or saved.

## Verified

- Differential: the old and new `pathWithinCwd`, `rebaseOutsideCwd` and `underRootAsWritten` over
  generated tokens and seven roots (POSIX, Windows, `~`), run on the round-1 head.
- `test/src/composables/pathWithinCwd.spec.ts`: the spellings reached directly, through `./`, through
  a cancelled directory and as absolute paths, each kept exactly; a root spelled `/./proj`, a root
  holding a `\`, outside and home paths; `~/` and Windows unchanged; a generated property of exact
  preservation.
- `test/src/composables/tildeBackslashLink.spec.ts`: from a printed line through `findFilePathLinks`
  to the pane path and the request, including a cell whose directory holds a `\`.
- `test/src/composables/terminalLinkActions.spec.ts`: Copy of a POSIX `~\` name, and of a home path
  with a later `~\` name.
- `test/server/files/mdImageSrc.spec.ts`: encoded, nested and document-relative image references.
- `test/server/backends/files/files-raw-ambiguous.spec.ts`: the raw route refuses by the base it
  serves from, not by the workspace's entries.
- Mutations, each red: checking the workspace instead of the serving base; folding a POSIX root;
  deciding on the root-relative part only; keeping the `~\` prefix but folding later backslashes;
  Copy treating any `~\` as relative; the image rewrite always folding.
