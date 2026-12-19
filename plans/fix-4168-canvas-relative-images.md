# fix: the Canvas shows a Markdown file's relative images outside the workspace (#4168)

## Problem

A document in a project outside the workspace reaches the markdown View by absolute path. The
shared resolver (`@mulmoclaude/markdown-utils`) dropped that path's leading `/`, so its image URL
named a workspace-relative path and 404'd. Restoring the `/` alone is not enough here:
`/api/files/raw` without `?cwd=` only serves from the workspace, so an absolute path in another
project was refused (403) unless the workspace happened to be its ancestor.

## Change

1. Upstream (receptron/mulmoclaude#3895): the resolver keeps the leading `/` of an absolute base.
2. Here: `/api/files/raw` with no `?project=` / `?cwd=` and an absolute `path` serves it from
   whichever served directory holds it — the workspace or a live session's directory
   (`rootContaining`, the same root set as the document watcher). Anything served this way was
   already served by `?cwd=<that directory>&path=<abs>`; the reachable set does not grow.
3. Bump `@mulmoclaude/markdown-utils` once (1) is released.

## Divergence from MulmoClaude

MulmoClaude's raw route has no session directories, so it has no counterpart for (2).

## Verification

- Route specs: an absolute path in a session directory is served; one in the workspace still is;
  one under no served directory, one climbing out with `..`, and one through a symlink leading out
  are refused. The first fails without the route change.
- Scratch server: a Shell cell in a project outside the workspace, `presentDocument` on a document
  with `![a](./images/a.png)`. Before: the image request 404s. With the patched resolver and this
  route: 200 and the image renders.
