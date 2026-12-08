# fix: images under artifacts/images/ are not shown in a presented document (#3925)

## Cause

The markdown plugin's View rewrites every image reference before rendering, through
`resolveImageSrc` in `@mulmoclaude/markdown-utils`. A path under `artifacts/images/` becomes
`/artifacts/images/<rest>`; anything else becomes `/api/files/raw?path=...`. The first form assumes
the host mounts that folder at that URL, which MulmoClaude does (`artifactMount`, its `server/index.ts`).
MulmoTerminal had no such route, so the request fell to the dev redirect (a loop through Vite) or the
SPA fallback (`index.html`), and the image showed broken. Images under `data/` took the second form
and worked.

## Fix

Mount `GET /artifacts/images/<rest>` in MulmoTerminal, as MulmoClaude does, rather than change the
shared package: the URL is the reference host's, and MulmoTerminal's Vite config already proxies
`/artifacts` to Express.

- `server/backends/files/artifactImagePath.ts` (pure): the workspace-relative path a request tail
  names, or null. Media extensions only (MulmoClaude's `IMAGE_EXT_RE`); any empty, dot or dotfile
  segment is refused, and so is a `\` (Windows reads it as a separator, POSIX as part of a name, so
  either reading would serve what the raw route serves under the other).
- `server/backends/files/artifactImages.ts`: contains that path in the workspace with
  `resolveContained` and serves it with `sendRawFile`, asking the containment again once the file is
  open. So it serves a subset of what `/api/files/raw?path=artifacts/images/...` already serves,
  with the same headers (`nosniff`, `sandbox` for SVG) and Range.
- Mounted beside the `/artifacts/html` preview route, so it comes before the dev redirect and the SPA
  fallback.

## Not changed

- The containment is the workspace, the raw route's own, rather than MulmoClaude's per-mount scope; a
  link from `artifacts/images` to another workspace folder is served, as the raw route serves that
  file anyway.
- Other `/artifacts/*` folders MulmoClaude mounts are not added: nothing here was found rewriting a
  reference to them.

## Tests

- `test/server/backends/files/artifactImagePath.spec.ts`: served and refused tails.
- `test/server/backends/files/artifactImages.spec.ts`: bytes and headers, an encoded name, encoded
  climbs, a non-media file, and a folder linking out of the workspace. Each guard was removed in turn
  and a spec failed.
