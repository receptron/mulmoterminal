# feat: `view.page` in the shared-app preview (receptron/sharedapp#142)

## Why

`@receptron/sharedapp` 0.52.0 lets a view ask for the older rows of a capped index collection
(`view.page`), and MulmoServer answers it on published pages with a cursor query. The preview pane
must answer it too, or a page that pages works when published and not while being authored.

## Decisions

- **Same shape as production.** Publish marks the index cap `limit.paged`; the payload offers the
  collection on the page that reads it (`PreviewPage.paged`, absent when empty, like `live`), and
  the parent judges a page ask against that list (`viewConfig.paged`).
- **Which collections.** A marked cap on a whole-collection read only. A reader's own rows and a
  `readPublished` read are not offered, even marked: production offers no cursor for them.
- **How the batch is cut.** The preview already reads a collection whole and cuts the newest window
  (`capped`). A batch is the next slice of that same ordered list (`inCapOrder`), so it continues
  the window exactly as the published cursor does: same order, same tie-break, no row twice.
- **Asked again on the server.** `POST /api/shared-app/preview/page` re-derives the page's request
  from the preview and refuses a collection that page may not page. The pane is the parent of a
  sandboxed frame, and the frame chose the cid.
- **Nobody looked vs the end.** A refused read, an unknown page or collection, or a cursor the list
  does not hold is `{ ok: false }`, which the pane rejects and the parent answers `known: false`.
  It is never an empty batch, which would tell the page its list had ended.

## Files

- `server/backends/sharedApp/previewPaging.ts`: the pure decisions (`pagedCids`, `withPaging`,
  `pagedRequest`, `pageAfter`).
- `server/backends/sharedApp/previewPage.ts`: one ask, read through the page's own request.
- `server/backends/sharedApp/preview.ts`: `capped` split into `inCapOrder` plus the window cut,
  `readUncapped` exposed, `requests` carried on the success payload.
- `server/backends/sharedApp/sharedAppPreviewRoutes.ts`: the page route.
- `src/utils/sharedAppPreviewPage.ts`, `SharedAppPreview.vue`: the `page` port and `viewConfig.paged`.

## Verification

- `capped` and `visibleRows` were differentially checked, old beside new, over generated inputs
  with no mismatch.
- A property test walks generated lists in batches: the first batch equals `capped`, and the walk
  together equals the whole ordered list.
- Every decision above was mutated and each mutant fails a test.
