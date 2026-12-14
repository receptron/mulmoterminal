# feat: preview an HTML page too large to edit, and open a page or SVG in a tab (#4033, step 1-②)

## Problem

The Files pane reads every opened file through the text route first. Past the edit cap that route
answers 413, and the pane showed the "not text" panel with **Open in OS**, for an `.html` too. So a
large page an agent wrote could not be seen in the pane at all, although the page route that draws
a page's Preview (`/api/files/page/...`) streams the file with no size cap.

## Change

- `previewsPastEditCap(kind)` (`src/components/filesPreviewMode.ts`, pure) is true for `html` only. An
  SVG comes from the raw route, which has a size cap of its own; every other Preview is rendered from
  the text and refused past the edit cap.
- The text route's 413 says whether the page route would serve the file (`pageServable: true`),
  from the page route's own rule (`pageServable` in `server/backends/files/filesPage.ts`): an HTML file,
  contained in the workspace or a live session's directory, with the request's own root. The pane may
  have no root, or one the page route refuses. Asking on the 413 costs no second request and adds no
  wait between the read and its adoption.
- `useOpenFile`: on a 413 that says so, for an HTML file on this host, the file is adopted with
  `previewOnly` set. The adoption is otherwise exactly as before: `unpreviewable` set, the buffer
  empty and clean. So every edit guard still holds: the explicit ones key on `unpreviewable`, and
  flush and pagehide on the buffer being clean.
  `previewOnly` is decided by each adopter, as `grantedMediaSrc` is.
- Leaving a file no longer clears `unpreviewable` before the next read lands. It used to, which left
  the empty buffer behind a refused file unguarded while the read was out, and for good if the read
  failed; Save, then Overwrite on the 409, could write it over the file. Now the read that lands
  decides.
- `FilesPane.vue`: with `previewOnly` and no Canvas, the Preview frame replaces the panel. The
  Edit / Preview toggle is hidden, since there is no editor to switch to. One computed
  (`previewFrameShown`) decides both whether the frame is up and whether a non-Markdown frame
  loads, so a page never runs under the Canvas. Leaving the Canvas over such a page remembers
  Preview as the session's view.
- The header's open-in-new button now covers `html` and `svg` at any size it is offered, opening the
  file itself from the route its Preview uses (`previewTabUrl`), under the same sandbox CSP.
  #3238 left them out because a tab has no toolbar document for them. The issue asks for the button,
  and a clicked page already opens this way. The tooltip no longer promises a Source view for these
  (all five locales).

## Not changed

- The window between a file switch's flush and its read landing, during which an edit to the
  previous file can be lost. It predates this change and is not widened by it.
- On a root the page route refuses, a small page's Preview, and now its tab, open a 403. This is
  the documented behaviour of that view (`docs/file-surfaces.md`).

- `MAX_EDIT_BYTES`, the raw route's own cap, and every server route.
- What a page outside the cell does (step 1-①).
- A large page gets no external-change refresh: the version route answers 413 past the cap too, and
  the check stands aside, as it does for large media.

## Verification

- `pageServable` is pinned to what the page route actually answers, case by case, and the text
  route's 413 to carrying it (`filesPage.spec.ts`, `files-browse.spec.ts`).
- `test/src/components/filesPaneLargePage.spec.ts` covers the page from the page route: no panel, no
  toggle, the tab button's URL, and no write on Cmd/Ctrl+S. The panel stays for a refused root, for
  no root, for a large SVG and for a large Markdown file. It also covers Canvas taking the pane
  without loading the page beneath it, and leaving the file, both to an editable page and to another
  refused file. The guard holds while the next read is out and after it fails.
- Each decision was broken on purpose, and a spec went red every time.
