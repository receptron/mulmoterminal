# feat: preview an HTML page or SVG too large to edit (#4033, step 1-②)

## Problem

The Files pane reads every opened file through the text route first. Past the edit cap that route
answers 413, and the pane showed the "not text" panel with **Open in OS** — for an `.html` too. So a
large page an agent wrote could not be seen in the pane at all, although the route that draws a
page's Preview (`/api/files/page/...`) streams the file and has no size cap, and neither does the raw
route an SVG's Preview comes from.

## Change

- `previewsPastEditCap(kind)` (`src/components/filesPreviewMode.ts`, pure): a 413 keeps its Preview
  only for `html` and `svg`, the two kinds served as bytes. Markdown, tables, JSON and gatecrasher
  are rendered by the server from the text and refused past the same cap, so they keep the panel.
- `useOpenFile`: on that 413 the file is adopted as before (`unpreviewable` set, buffer empty and
  clean) and `previewOnly` is set. Every edit guard keys on `unpreviewable`, so none of them changes:
  the empty buffer still cannot be saved, and there is no Changes, History or outline.
  `previewOnly` is decided by each adopter, as `grantedMediaSrc` is.
- `FilesPane.vue`: with `previewOnly` the Preview frame is shown in place of the panel, and the
  Edit / Preview toggle is hidden (there is no editor to switch to).
- The header's open-in-new button now covers `html` and `svg` too, at any size, opening the file
  itself from the same route its Preview uses (`previewTabUrl`). #3238 left them out because a tab
  has no toolbar document for them; the issue asks for the button, and a clicked page already opens
  this way.

## Not changed

- `MAX_EDIT_BYTES`, and every server route.
- What a page outside the cell does (step 1-①).
- A large page gets no external-change refresh: the version route answers 413 past the cap too, and
  the check stands aside, as it does for large media.

## Verification

- Specs: the rule in both directions; the pane for a large page and SVG (frame, no panel, no toggle,
  new-tab button, no write on Cmd/Ctrl+S); a large Markdown file keeps the panel; switching away
  clears the state, to an editable page and to another refused file.
- Each decision was broken on purpose and a spec went red.
