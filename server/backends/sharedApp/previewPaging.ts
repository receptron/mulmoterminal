// `view.page` in the preview, decided without reading anything: which collections a page may page
// through, and which rows follow the one it names.
//
// Production answers with a query — the cap's order, `startAfter` the cursor row's snapshot, one row
// past the page (mulmoserver `viewPage.ts`). The pane already reads a collection whole and cuts the
// newest window off it (`capped`), so the same answer is the next slice of that same ordered list.
import { previewPageKey, type PreviewDataset, type PreviewPage } from "../../../common/sharedAppPreview.js";
import type { PageRequest, RequestedCollection } from "./preview.js";

/** What the pane is told: the batch, or "nobody looked". */
export type PreviewPageAnswer = { ok: true; rows: PreviewDataset; more: boolean } | { ok: false };

/** A collection production would let this page ask about: an index cap publish marked `paged`, on a
 *  whole-collection read. A `readPublished` one is NOT, even marked — production applies its cap on
 *  the client and offers no cursor (mulmoserver `publicPagedCids`), and a preview that paged it
 *  would draw older rows the published page can never fetch. */
const isPageable = (want: RequestedCollection): boolean => want.scope === "all" && want.limit?.paged === true && want.publishedField === undefined;

export const pagedCids = (collections: readonly RequestedCollection[]): string[] => collections.filter(isPageable).map((want) => want.cid);

/** Every page, carrying the collections it may page — absent rather than `[]`, as `live` is. */
export const withPaging = (pages: readonly PreviewPage[], requests: readonly PageRequest[]): PreviewPage[] =>
  pages.map((page) => {
    const key = previewPageKey(page.audience, page.id);
    const paged = pagedCids(requests.find((request) => request.key === key)?.collections ?? []);
    return paged.length === 0 ? page : { ...page, paged };
  });

/** The pages as the pane is handed them, and the requests `view.page` reads them through — one
 *  spread, so the two are always built from the same list. */
export const pagingOf = (pages: readonly PreviewPage[], requests: readonly PageRequest[]): { pages: PreviewPage[]; requests: PageRequest[] } => ({
  pages: withPaging(pages, requests),
  requests: [...requests],
});

/** The request a page made of `cid`, and its cap — or null when the page may not page it. Asked
 *  again here rather than trusted from the pane: the pane is the parent of a sandboxed frame, and
 *  the frame chose the cid. */
export const pagedRequest = (
  requests: readonly PageRequest[],
  key: string,
  cid: string,
): { want: RequestedCollection; cap: { rows: number; field: string } } | null => {
  const want = requests.find((request) => request.key === key)?.collections.find((collection) => collection.cid === cid);
  if (want === undefined || want.limit === undefined || !isPageable(want)) return null;
  return { want, cap: want.limit };
};

/** Where the batch starts: the top for the first page, just past the cursor row after that. A
 *  cursor the list does not hold — the row is gone, or has no stamp and so was never in the order —
 *  is null: answering "no more" would tell the page it reached the end when it did not. */
const startOf = (ordered: PreviewDataset, after: string | undefined): number | null => {
  if (after === undefined) return 0;
  const at = ordered.findIndex((row) => row.id === after);
  return at === -1 ? null : at + 1;
};

/** The `rows` rows after `after` in `ordered`, and whether anything follows them. */
export const pageAfter = (ordered: PreviewDataset, rows: number, after: string | undefined): PreviewPageAnswer => {
  const start = startOf(ordered, after);
  if (start === null) return { ok: false };
  return { ok: true, rows: ordered.slice(start, start + rows), more: ordered.length > start + rows };
};
