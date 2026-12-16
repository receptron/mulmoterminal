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

- `src/composables/pathWithinCwd.ts`: the link helpers fold `\` to `/` only where it separates — a
  drive root or a UNC share (`separatesOnBackslash`). On any other root nothing is folded, neither the
  token nor the cell's directory, since there `\` is part of a name. So `~\.\a.md`, `./~\.\a.md`,
  `/./proj/~\a.md`, `/other/~\x/a.md`, `~/docs/~\x/a.md` and a cell whose own directory holds a `~\`
  name all address the file they name.

  This is the rule stated as what is PERMITTED. Two review rounds first widened a rule that listed the
  `~\` spellings to keep, and each round found a spelling it missed (a root spelled `/./proj`, a root
  holding `\`, a cell directory containing `~\`). It also changes one thing beyond `~\`: a POSIX token
  like `a\b.md` is no longer folded to `a/b.md`. That is the POSIX meaning, Copy/Reveal already read
  it that way, and no pre-existing test depended on the fold.
- `src/composables/terminalLinkActions.ts`: Copy and Reveal read a printed name STARTING `~\` as
  relative to the cell on such a root; a `~/` path stays a home path whatever its later names are.
- `server/files/mdImageSrc.ts`: in a Markdown image reference, a `/`-separated segment starting `~\`
  keeps its backslashes when the server's filesystem allows `\` in a name. Every other `\` still
  separates, as authors writing `..\images\x.png` expect.
- `src/components/filesPreviewSrc.ts`: an HTML file whose path holds `\` has no Preview, since the page
  route refuses such a segment; its source view is unchanged.
- `server/backends/files/files.ts`: the raw route refuses (`422`, `ambiguousWith`) a path that is `~`
  or starts `~/` or `~\` when the base it serves from (workspace, session or project) has a `~` folder
  or an entry with that exact name, as the browse routes do. `entryKind` moved out of
  `files-browse.ts` into `server/files/entryKind.ts`, unchanged, so both routes use it.

A browse or raw request for a kept name still has its leading `~\` read from home by the server
when the base has no clashing entry: what changes is that a base that does have one is refused
instead of served the home file.

Left alone, pre-existing: Files row actions that build an absolute path (`canvasOpenFile.ts`,
`filesRowActions.ts`) drop a trailing `\` from a POSIX cell directory ending in one; and UNC support
beyond keeping today's fold. Left alone: the document watcher's channel name still folds backslashes (`common/fileChannel.ts`).
It decides which change notifications a document hears, not which file is read or saved.

## Verified

- Differential: the old and new helpers over generated tokens and seven roots, run on the round-1
  head; the rule has since been widened and the widening is pinned by the tests below.
- `test/src/composables/pathWithinCwd.spec.ts`: the `~\` spellings reached directly, through `./`, a
  cancelled directory and absolute paths, each kept exactly; a root spelled `/./proj`, a root holding
  `\`, a cell directory containing `~\`, outside and home paths; a UNC share and a drive root still
  fold; a generated property of exact preservation.
- `test/src/composables/tildeBackslashLink.spec.ts`: from a printed line through `findFilePathLinks`
  to the pane path and the request.
- `test/src/composables/terminalLinkActions.spec.ts`: Copy on POSIX, on a drive root and on a UNC share.
- `test/server/files/mdImageSrc.spec.ts` (including mixed references) and the rendered-document test in
  `files-browse-tilde-image.spec.ts`; `filesPreviewSrc.spec.ts` for the HTML Preview.
- `test/server/backends/files/files-raw-ambiguous.spec.ts`: refusal by the base served from —
  workspace, a session with and without a clash, a project.
- Mutations, each red: the earlier token-based rule; a UNC share treated as POSIX; checking the
  workspace instead of the serving base; skipping the check for a session; the rendered document
  passing `false`; keeping the `~\` prefix but folding later backslashes; Copy treating any `~\` as
  relative; the image rewrite always folding.
