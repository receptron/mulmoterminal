# feat: hand previewed pages the seats left (receptron/sharedapp#143)

## Why

`@receptron/sharedapp@0.53.0` does two things:

- Publish puts `capacity: { cid: n }` on the documents each audience reads: `config/public`, and each tier's projection.
- A view receives seats left as the third argument of `onState`.

mulmoserver now hands every published page those seats (receptron/mulmoserver#372). The preview pane and the headless run must hand a page the same thing, or a page that draws "3 places left" previews as "unknown" and looks broken.

## Decisions

- **Seats left, `max(0, capacity − count)`**, computed by the package's `seatsOf`. The page never sees a raw count.
- **Each page's own document decides.** The public page is told the capacities on `config/public`; a tier page is told its tier's. No page is told about a collection another audience reaches.
- **Read on the server with the author's credentials, and followed as production follows it.** The pane has no Firestore of its own. Each preview read reads every capacity collection's counter. The existing record stream (`watchPreviewRecords`) also subscribes to those counters. When one moves (a signup elsewhere), it sends `{ seatsMoved: cid }`, with no number, and the pane re-reads the preview. So the seats are always computed by the same server path, through the package's `seatsOf`. The listener's opening snapshot is sent too: the pane's numbers came from an earlier, separate read, so skipping it could lose a signup between the two. Re-reads triggered by moves are single-flight (`singleFlight`): one in flight, at most one queued behind it, so a burst of signups costs two re-reads, not one each. A page handed seats opens the stream even if it watches no records (`needsStream`).
- **Absent means unknown.** A counter that is missing (an app never published), malformed, or refused is left out of the map. A page whose document names no capacity carries no `seats` key at all.

## What changes

- `server/backends/sharedApp/previewSeats.ts`:
  - `seatPages(pages, docs, readCounter)` reads each capacity collection's counter once per read, then puts `seats` on each page whose audience's document names a capacity. It also returns `seatCids`, the counters the stream follows.
  - `countersOf(handle, aid)` reads `apps/{aid}/counters/{cid}`.
- `preview.ts` seats the pages before paging and watches are derived.
- `common/sharedAppPreview.ts`: `PreviewPage.seats?`.
- The pane: `asSeats` in `sharedAppPreviewPayload.ts` reads `seats` back. It keeps whole numbers at least zero (`0` is a full collection). `SharedAppPreview.vue` offers the `seats` port and re-sends the state when they change.
- The headless run: `headlessInputsOf` (moved out of `headlessPreview.ts`, which was at its line limit) carries `seats` to each page, and the harness offers the port.
- The dependency moves to `@receptron/sharedapp@^0.53.0`.

## Tests

- `test/server/backends/sharedApp/sharedAppPreviewSeats.spec.ts` covers:
  - the per-audience source;
  - one read per counter;
  - missing, refused and malformed counters;
  - an invalid capacity;
  - the counter path;
  - the headless inputs.
- `test/src/components/SharedAppPreviewSeats.spec.ts`: the pane's state message carries the page's seats, and no key when there are none.
- `test/src/utils/sharedAppPreviewPayload.spec.ts`: the `seats` reader.
- `test/server/backends/headlessPreview.spec.ts`: in a real browser, a page draws the seats a headless run hands it. That run is separate from the main one, because a run takes at most `LIMITS.pages` pages.
