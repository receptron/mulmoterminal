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
- The text route's 413 carries the page route's URL for the file it refused (`pageUrl`), from
  `servedPageUrl` in `server/backends/files/filesPage.ts`. It is given only when the page route would
  serve exactly that file. The URL must be one every reader resolves alike (`stablePageUrl` in
  `common/filesPage.ts`: an absolute base, no `.`, `..` or empty segment and no backslash, and it
  parses back to the same names). Its base must be the workspace or a live session's directory, with
  the path contained in it. And it must open, without blocking and through the containment recheck
  (`openVerifiedForRead`), as a regular file with the identity the text route's own bigint stat
  recorded. The two routes resolve their bases by different rules (a relative root, a
  path the pane rebased), so the pane never builds this URL itself. Asking on the 413 costs no second
  request and adds no wait between the read and its adoption.
- `useOpenFile`: on a 413 carrying a URL on the page route, for an HTML file on this host, the file
  is adopted with `previewOnlySrc` set to it; the frame and the tab both use that URL. The adoption is otherwise exactly as before: `unpreviewable` set, the buffer
  empty and clean. So every edit guard still holds: the explicit ones key on `unpreviewable`, and
  flush and pagehide on the buffer being clean.
  `previewOnlySrc` is decided by each adopter, as `grantedMediaSrc` is.
- Leaving a file no longer clears `unpreviewable` before the next read lands. It used to, which left
  the empty buffer behind a refused file unguarded while the read was out, and for good if the read
  failed; Save, then Overwrite on the 409, could write it over the file. Now the read that lands
  decides.
- `FilesPane.vue`: with `previewOnlySrc` and no Canvas, the Preview frame replaces the panel. The
  Edit / Preview toggle is hidden, since there is no editor to switch to. One computed
  (`previewFrameShown`) decides both whether the frame is up and whether a non-Markdown frame
  loads, so a page never runs under the Canvas. Leaving the Canvas over such a page remembers
  Preview as the session's view.
- The header's open-in-new button now covers `html` and `svg` at any size it is offered, opening the
  file itself from the route its Preview uses (`previewTabUrl`), under the same sandbox CSP. It is
  offered only for an absolute root and a path every route resolves alike (`namesOneFile`): opened
  top-level, the URL must name the file the Preview drew. The button needs an open local file, and a
  re-root drops a page's URL.
  #3238 left them out because a tab has no toolbar document for them. The issue asks for the button,
  and a clicked page already opens this way. The tooltip no longer promises a Source view for these
  (all five locales).

## Not changed

- The window between a file switch's flush and its read landing, during which an edit to the
  previous file can be lost. It predates this change and is not widened by it.
- On a root the page route refuses, a small page's Preview, and now its tab, open a 403. This is
  the documented behaviour of that view (`docs/file-surfaces.md`).
- The Preview frame of an editable page still builds its URL from the pane's root, as it has since
  #2269, so a relative root typed into `/files` can draw a different file in the frame. Only the
  new tab and the server's URL were held to `namesOneFile`.

- `MAX_EDIT_BYTES`, the raw route's own cap, and every route but the text route's 413 body.
- What a page outside the cell does (step 1-①).
- A large page gets no external-change refresh: the version route answers 413 past the cap too, and
  the check stands aside, as it does for large media.

## Verification

- `servedPageUrl` is pinned case by case (`filesPage.spec.ts`). The cases include another file of the
  same name, a relative root, a dot segment, a backslash name and an unreadable page. They also
  include a page replaced after the text route's stat, an identity that differs only in its
  low bits, and a FIFO, which must not block. `stablePageUrl` is pinned in `test/common/filesPage.spec.ts`. With both routes mounted, the URL on
  the 413 draws the refused file's own bytes (`files-browse-too-large.spec.ts`).
- `test/src/components/filesPaneLargePage.spec.ts` covers the page from the page route: no panel, no
  toggle, the tab button's URL, and no write on Cmd/Ctrl+S. The panel stays when the server gives no
  URL, when the URL is not the page route's, for a large SVG and for a large Markdown file. The frame
  and the tab use the server's URL rather than one built from the pane's root, and a re-root drops it. It also covers Canvas taking the pane
  without loading the page beneath it, and leaving the file, both to an editable page and to another
  refused file. The guard holds while the next read is out and after it fails.
- Each decision was broken on purpose, and a spec went red every time.
