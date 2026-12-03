// THE OLDER ROWS OF A CAPPED INDEX (`view.page`), asked of the server for the page on screen.
//
// Its own module for the reason `sharedAppPreviewLookup.ts` is: the pane it serves is at its line
// limit, and this is a request and a narrowing with no browser and no component in it.
import type { Ref } from "vue";
import type { LookupAsk, PageAsk } from "@receptron/sharedapp/view";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "./fetchWithTimeout";
import { lookupOwnRow } from "./sharedAppPreviewLookup";
import { isRecord } from "../../common/isRecord";
import { previewPageKey, type PreviewDataset, type PreviewPage } from "../../common/sharedAppPreview";

/** The collections the parent may let this page name — only the page ON SCREEN's, and only while
 *  it has some, so a page without paging is judged against exactly the config it was before. */
export const pagedConfig = (page: PreviewPage | null): { paged?: string[] } => (page?.paged === undefined ? {} : { paged: page.paged });

/** A REJECTION for every failure, as `lookupOwnRow`'s: the parent answers it `known: false`, which
 *  is "nobody looked". Resolving `{ rows: [], more: false }` instead would tell the page it has
 *  reached the end of a list it has not. */
export async function previewPageRows(url: string, page: PreviewPage | null, ask: PageAsk): Promise<{ rows: PreviewDataset; more: boolean }> {
  if (page === null) throw new Error(`no page on screen to page ${ask.cid} for`);
  const request = { key: previewPageKey(page.audience, page.id), cid: ask.cid, ...(ask.after === undefined ? {} : { after: ask.after }) };
  const res = await fetchWithTimeout(
    url,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) },
    SLOW_COMMAND_TIMEOUT_MS,
  );
  const body: unknown = await res.json();
  if (!isRecord(body) || body.ok !== true || !Array.isArray(body.rows)) throw new Error(`the older rows of ${ask.cid} could not be read`);
  return { rows: body.rows.filter(isRecord), more: body.more === true };
}

/** The pane's two read ports, as the parent takes them.
 *
 *  `lookup` answers for the one key a page names — the half `mine` cannot cover, because a composite
 *  id has no range the rules will list. `page` reads THE PAGE ON SCREEN WHEN ASKED, as `perform`
 *  does, because the page changes under the parent. */
export const previewReadPorts = (url: (path: string) => string, onScreen: Readonly<Ref<PreviewPage | null>>) => ({
  lookup: (ask: LookupAsk) => lookupOwnRow(url("lookup"), ask),
  page: (ask: PageAsk) => previewPageRows(url("page"), onScreen.value, ask),
});
